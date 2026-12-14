import { getResendClient } from './resend-client.js';
import { EMAIL_CONFIG } from '../config/email-config.js';

/** Escapes user-supplied text before it goes into the HTML email. */
const escapeHtml = (text: string) =>
    text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');

/**
 * Emails a new user report to REPORT_EMAIL so it can be reviewed within 24 hours
 * (Apple Guideline 1.2). Never throws: the report is already saved, and a failed email
 * shouldn't turn the user's report into an error.
 */
export async function sendReportEmail({
    reportId,
    reason,
    details,
    reporter,
    reported,
}: {
    reportId: string;
    reason: string;
    details: string | null;
    reporter: { id: string; username: string | null };
    reported: { id: string; username: string | null };
}): Promise<void> {
    if (!EMAIL_CONFIG.reportEmail) {
        console.warn(`[report] REPORT_EMAIL not set; report ${reportId} saved to the database only`);
        return;
    }

    const who = (u: { id: string; username: string | null }) =>
        `${u.username ? '@' + escapeHtml(u.username) : '(no username)'} <span style="color:#999">(${escapeHtml(u.id)})</span>`;

    const html = `
<div style="font-family: sans-serif; max-width: 520px; padding: 20px;">
    <h2 style="color: #333;">New user report</h2>
    <p><strong>Reported:</strong> ${who(reported)}</p>
    <p><strong>Reported by:</strong> ${who(reporter)}</p>
    <p><strong>Reason:</strong> ${escapeHtml(reason)}</p>
    <p><strong>Details:</strong><br/>${details ? escapeHtml(details).replace(/\n/g, '<br/>') : '<em>none</em>'}</p>
    <p style="color: #999; font-size: 13px;">Report id ${escapeHtml(reportId)}. Apple expects reports to be reviewed within 24 hours.</p>
</div>`.trim();

    try {
        const resend = getResendClient();
        const { error } = await resend.emails.send({
            from: EMAIL_CONFIG.fromEmail,
            to: EMAIL_CONFIG.reportEmail,
            subject: `${EMAIL_CONFIG.appName} - User report: ${reason}`,
            html,
        });
        if (error) {
            console.error(`[report] Failed to email report ${reportId}:`, error.message);
        }
    } catch (error) {
        console.error(`[report] Failed to email report ${reportId}:`, error instanceof Error ? error.message : error);
    }
}
