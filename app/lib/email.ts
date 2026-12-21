/** Send a verification email through Resend's HTTPS API (no extra npm packages needed). */
export async function sendVerificationEmail(params: {
  to: string;
  verifyUrl: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) {
    return {
      ok: false,
      error: "Email sending is not configured (missing RESEND_API_KEY).",
    };
  }
  const from = process.env.EMAIL_FROM?.trim() || "barron47 <noreply@barron47.com>";

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [params.to],
        subject: "Verify your barron47.com email",
        text: [
          "Verify your email address for barron47.com:",
          "",
          params.verifyUrl,
          "",
          "This link expires in 24 hours. If you didn't request this, you can ignore this email.",
        ].join("\n"),
        html: `
          <div style="font-family: Tahoma, Arial, sans-serif; color: #111; line-height: 1.5;">
            <h2 style="margin: 0 0 12px; color: #6d1a2c;">Verify your email</h2>
            <p>Click the button below to verify your email address on <b>barron47.com</b>:</p>
            <p style="margin: 18px 0;">
              <a href="${params.verifyUrl}" style="background: #6d1a2c; color: #fff; padding: 10px 16px; text-decoration: none; font-weight: bold; border-radius: 3px; display: inline-block;">
                Verify Email
              </a>
            </p>
            <p style="font-size: 12px; color: #555;">Or copy this link into your browser:<br/>${params.verifyUrl}</p>
            <p style="font-size: 11px; color: #777;">This link expires in 24 hours.</p>
          </div>
        `,
      }),
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      return { ok: false, error: detail || `Resend returned HTTP ${res.status}.` };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Failed to send email.",
    };
  }
}
