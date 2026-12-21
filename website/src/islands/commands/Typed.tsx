import { Fragment } from "react";

const gpuValues: Record<string, string> = { image: "movo:cuda", flags: "--gpus all" };

export function Typed({ line }: { line: string }) {
  return (
    <code>
      {line.split(" ").map((word, index) => (
        <Fragment key={index}>
          {index > 0 && " "}
          <span className="w">
            {index === 0 ? <b>{word}</b> : /^https?:/.test(word) ? <u>{word}</u> : word}
          </span>
        </Fragment>
      ))}
    </code>
  );
}

export function Gpu({ message }: { message: string }) {
  return message.split(/\{(\w+)\}/).map((part, index) =>
    index % 2 === 0 ? (
      part
    ) : (
      <span key={index} className="w">
        {gpuValues[part]}
      </span>
    ),
  );
}
