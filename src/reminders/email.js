// Sends a plain-text email through the Resend REST API.

const RESEND_URL = "https://api.resend.com/emails";
// Resend's shared sender needs no domain, but only delivers to the Resend account's own address.
const SENDER = "Quadrant <onboarding@resend.dev>";

export async function sendEmail({ apiKey, to }, { subject, text }, fetchFn) {
  const res = await fetchFn(RESEND_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: SENDER, to: [to], subject, text }),
  });
  return { ok: res.ok, status: res.status };
}
