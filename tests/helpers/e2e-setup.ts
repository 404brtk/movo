export default async function setup() {
  const response = await fetch("http://127.0.0.1:4311/api/onboarding/complete", {
    method: "POST",
  });
  if (!response.ok) {
    throw new Error(`Could not prepare browser test server (${response.status}).`);
  }
}
