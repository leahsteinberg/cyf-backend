export const EMAIL_CONFIG = {
    apiKey: process.env.RESEND_API_KEY || '',
    fromEmail: process.env.FROM_EMAIL || 'onboarding@resend.dev',
    appName: 'Call Your Friends',
    /** Where user reports are emailed. Unset = reports are only saved to the database. */
    reportEmail: process.env.REPORT_EMAIL || '',
};
