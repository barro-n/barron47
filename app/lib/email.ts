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

function escapeEmailHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Forward a feature request web form submission via Resend to CONTACT_EMAIL (default barron47@proton.me). */
export async function sendFeatureRequestEmail(params: {
  name?: string | null;
  replyTo?: string | null;
  username?: string | null;
  message: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) {
    return {
      ok: false,
      error: "Email sending is not configured (missing RESEND_API_KEY).",
    };
  }
  const from = process.env.EMAIL_FROM?.trim() || "barron47 <noreply@barron47.com>";
  const to = process.env.CONTACT_EMAIL?.trim() || "barron47@proton.me";
  const senderLabel = params.username || params.name || "Anonymous";

  const payload: Record<string, unknown> = {
    from,
    to: [to],
    subject: `[barron47] Feature request from ${senderLabel}`,
    text: [
      `From: ${senderLabel}`,
      params.username ? `Account: ${params.username}` : null,
      params.replyTo ? `Reply-To: ${params.replyTo}` : null,
      "",
      params.message,
    ]
      .filter((line): line is string => line !== null)
      .join("\n"),
    html: `
      <div style="font-family: Tahoma, Arial, sans-serif; color: #111; line-height: 1.5;">
        <h2 style="margin: 0 0 10px; color: #6d1a2c;">New Feature Request</h2>
        <p style="font-size: 13px; margin: 0 0 6px;"><b>From:</b> ${escapeEmailHtml(senderLabel)}</p>
        ${params.username ? `<p style="font-size: 13px; margin: 0 0 6px;"><b>Account:</b> ${escapeEmailHtml(params.username)}</p>` : ""}
        ${params.replyTo ? `<p style="font-size: 13px; margin: 0 0 12px;"><b>Reply-To:</b> ${escapeEmailHtml(params.replyTo)}</p>` : ""}
        <div style="background: #f4f4f5; border: 1px solid #d4d4d8; padding: 12px; white-space: pre-wrap; font-size: 13px;">${escapeEmailHtml(params.message)}</div>
      </div>
    `,
  };

  if (params.replyTo) {
    payload.reply_to = params.replyTo;
  }

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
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

/** Notify barron/admin via Resend when they receive a new direct message. */
export async function sendDirectMessageEmail(params: {
  toEmail: string;
  fromUsername: string;
  message: string;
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
        to: [params.toEmail],
        subject: `[barron47] New message from ${params.fromUsername}`,
        text: `New direct message from ${params.fromUsername}:\n\n${params.message}\n\nOpen barron47 chat to reply: https://barron47.com`,
        html: `
          <div style="font-family: Tahoma, Arial, sans-serif; color: #111; line-height: 1.5;">
            <h2 style="margin: 0 0 10px; color: #6d1a2c;">New Message from ${escapeEmailHtml(params.fromUsername)}</h2>
            <div style="background: #f4f4f5; border: 1px solid #d4d4d8; padding: 12px; white-space: pre-wrap; font-size: 13px; margin-bottom: 12px;">${escapeEmailHtml(params.message)}</div>
            <p style="font-size: 12px; margin: 0;">
              <a href="https://barron47.com" style="color: #6d1a2c; font-weight: bold;">Open barron47.com to reply</a>
            </p>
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
