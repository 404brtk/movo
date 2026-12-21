FROM oven/bun:1.4.4 AS bun
FROM node:26.15.1-trixie-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates xz-utils \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app

FROM base AS build
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
COPY package.json bun.lock bunfig.toml ./
COPY website/package.json ./website/
RUN --mount=type=cache,target=/root/.bun/install/cache HUSKY=0 bun install --frozen-lockfile --filter movo
COPY src/server ./src/server
COPY src/shared ./src/shared
COPY tooling/install-media-tools.ts ./tooling/
RUN ffmpeg="$(node tooling/install-media-tools.ts /tools)" \
    && ytdlp="$(node tooling/install-media-tools.ts /tools --yt-dlp)" \
    && cp -a "$ffmpeg" /bin-tools && cp "$ytdlp/yt-dlp" /bin-tools/ \
    && chmod 755 /bin-tools/ffmpeg /bin-tools/ffprobe /bin-tools/yt-dlp
COPY . .
RUN bun run build && node tooling/desktop/prepare.ts --without-node

FROM base AS cuda-libs
RUN apt-get update && apt-get install -y --no-install-recommends unzip
ADD --checksum=sha256:4c066a1cdded76a9dd7720f8be8669c0acddb183f46836beff07f876b44a8116 \
    https://github.com/handy-computer/transcribe.cpp/releases/download/v0.5.2/transcribe-native-0.5.2-linux-x86_64-cuda.tar.gz engine.tar.gz
ADD --checksum=sha256:25bba2dfb01d48a9b59ca474a1ac43c6ebf7011f1b0b8cc44f54eb6ac48a96c3 \
    https://files.pythonhosted.org/packages/bc/46/a92db19b8309581092a3add7e6fceb4c301a3fd233969856a8cbf042cd3c/nvidia_cuda_runtime_cu12-12.9.79-py3-none-manylinux2014_x86_64.manylinux_2_17_x86_64.whl runtime.whl
ADD --checksum=sha256:d7d51055f161b317c7105ddaae90e71eda059026074ffef93cf7cde2886bfe72 \
    https://files.pythonhosted.org/packages/7b/ea/9b6c36aef90766eebb4763aded157039e797ae9789c9c216e960d1d3cd47/nvidia_cublas_cu12-12.9.3.13-py3-none-manylinux_2_27_x86_64.whl cublas.whl
RUN mkdir /opt/transcribe \
    && tar -xzf engine.tar.gz --strip-components=1 -C /opt/transcribe \
    && unzip -q runtime.whl -d /opt/transcribe '*/lib/libcudart.so.12' '*.dist-info/*' \
    && unzip -q cublas.whl -d /opt/transcribe '*/lib/libcublas*.so.12' '*.dist-info/*'

FROM base AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 libvulkan1 mesa-vulkan-drivers \
    && rm -rf /var/lib/apt/lists/* \
    && install -d -o node -g node -m 0700 /data
COPY --from=build /bin-tools/ /usr/local/bin/
COPY --from=build /app/dist/desktop/ ./
ENV NODE_ENV=production MOVO_BIND_ADDRESS=0.0.0.0 MOVO_DATA_DIR=/data/library HF_HUB_CACHE=/data/models
USER node
EXPOSE 4310
HEALTHCHECK --start-period=20s --interval=30s --timeout=5s \
    CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 4310) + '/api/health').then(r => process.exit(r.ok ? 0 : 1))"]
CMD ["node", "dist/server/server/main.js"]

FROM runtime AS cuda
COPY --from=cuda-libs /opt/transcribe /opt/transcribe
ENV TRANSCRIBE_LIBRARY=/opt/transcribe/libtranscribe.so \
    LD_LIBRARY_PATH=/opt/transcribe/nvidia/cuda_runtime/lib:/opt/transcribe/nvidia/cublas/lib
RUN node -e "require('node:assert/strict').equal(require('./node_modules/transcribe-cpp/package.json').version, require('/opt/transcribe/contract.json').version)"

FROM runtime AS standard
