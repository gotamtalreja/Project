import nodemailer from 'nodemailer';

// Escape HTML to prevent injection in email templates
const escapeHtml = (str: string): string =>
    str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
       .replace(/"/g, '&quot;').replace(/'/g, '&#039;');

// [FIX H-06] Create transporter once at module level for connection reuse
let _transporter: ReturnType<typeof nodemailer.createTransport> | null = null;

const SMTP_TIMEOUT_MS = 8000;

const parseFrom = (raw: string): { name: string; email: string } => {
    const match = raw.match(/^(.*)<([^>]+)>\s*$/);
    if (match) {
        return {
            name: match[1].replace(/"/g, '').trim() || 'Student Showcase',
            email: match[2].trim(),
        };
    }
    return { name: 'Student Showcase', email: raw.trim() };
};

const isResendDevAddress = (value: string): boolean =>
    value.toLowerCase().includes('resend.dev');

const envValue = (key: string): string =>
    (process.env[key] || '').trim().replace(/^["']|["']$/g, '');

const getVerifiedGmailFrom = (): { name: string; email: string } | null => {
    const configured = envValue('EMAIL_FROM');
    if (configured && !isResendDevAddress(configured)) {
        return parseFrom(configured.includes('<') ? configured : `Student Showcase <${configured}>`);
    }
    const emailUser = envValue('EMAIL_USER');
    if (emailUser) {
        return { name: 'Student Showcase', email: emailUser };
    }
    return null;
};

const getResendFrom = (): string => {
    const configured = process.env.EMAIL_FROM || '';
    if (configured && !configured.toLowerCase().includes('@gmail.') && !configured.toLowerCase().includes('@googlemail.')) {
        return configured.includes('<') ? configured : `Student Showcase <${configured}>`;
    }
    return 'Student Showcase <beth.t@example.com>';
};

const getSmtpFrom = (): string => {
    if (process.env.EMAIL_FROM && !isResendDevAddress(process.env.EMAIL_FROM)) {
        return process.env.EMAIL_FROM.includes('<')
            ? process.env.EMAIL_FROM
            : `Student Showcase <${process.env.EMAIL_FROM}>`;
    }
    return `Student Showcase <${process.env.EMAIL_USER}>`;
};

const getTransporter = () => {
    if (!_transporter) {
        const port = Number(process.env.EMAIL_PORT) || 465;
        _transporter = nodemailer.createTransport({
            host: 'smtp.gmail.com',
            port,
            secure: port === 465,
            auth: {
                user: process.env.EMAIL_USER,
                pass: process.env.EMAIL_PASS,
            },
            connectionTimeout: SMTP_TIMEOUT_MS,
            greetingTimeout: SMTP_TIMEOUT_MS,
            socketTimeout: SMTP_TIMEOUT_MS,
            tls: {
                minVersion: 'TLSv1.2',
                rejectUnauthorized: true,
            },
        });
    }
    return _transporter;
};

type SendAttempt = { sent: true } | { sent: false; error: string };

const sendViaBrevo = async (mailOptions: nodemailer.SendMailOptions): Promise<SendAttempt> => {
    const apiKey = envValue('BREVO_API_KEY');
    if (!apiKey) {
        return { sent: false, error: 'BREVO_API_KEY is not set on Render' };
    }

    const from = getVerifiedGmailFrom();
    if (!from?.email) {
        return { sent: false, error: 'EMAIL_USER is not set. Use the same Gmail you verified in Brevo.' };
    }

    const to = mailOptions.to;
    const recipients = (Array.isArray(to) ? to.map(String) : [String(to)]).map((email) => ({ email }));

    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
            'api-key': apiKey,
            accept: 'application/json',
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            sender: from,
            to: recipients,
            subject: mailOptions.subject,
            htmlContent: mailOptions.html,
        }),
    });

    if (!response.ok) {
        const detail = await response.text();
        console.error('Brevo API error:', response.status, detail);
        if (response.status === 401 || response.status === 403) {
            return { sent: false, error: 'Brevo API key is invalid. Create a new key under SMTP & API → API Keys.' };
        }
        if (detail.toLowerCase().includes('sender') || response.status === 400) {
            return { sent: false, error: `Brevo rejected the sender ${from.email}. Verify that Gmail in Brevo → Senders.` };
        }
        return { sent: false, error: 'Brevo could not send the email. Check Render logs for the Brevo API error.' };
    }

    return { sent: true };
};

const sendViaSendGrid = async (mailOptions: nodemailer.SendMailOptions): Promise<boolean> => {
    const apiKey = process.env.SENDGRID_API_KEY;
    const from = getVerifiedGmailFrom();
    if (!apiKey || !from?.email) {
        return false;
    }

    const to = mailOptions.to;
    const recipients = (Array.isArray(to) ? to.map(String) : [String(to)]).map((email) => ({ email }));

    const response = await fetch('https://api.sendgrid.com/v3/mail/send', {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            personalizations: [{ to: recipients }],
            from,
            subject: mailOptions.subject,
            content: [{ type: 'text/html', value: mailOptions.html }],
        }),
    });

    if (!response.ok) {
        const detail = await response.text();
        console.error('SendGrid API error:', response.status, detail);
        return false;
    }

    return true;
};

const sendViaResend = async (mailOptions: nodemailer.SendMailOptions): Promise<boolean> => {
    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) {
        return false;
    }

    const to = mailOptions.to;
    const recipients = Array.isArray(to) ? to.map(String) : [String(to)];

    const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            from: getResendFrom(),
            to: recipients,
            subject: mailOptions.subject,
            html: mailOptions.html,
        }),
    });

    if (!response.ok) {
        const detail = await response.text();
        console.error('Resend API error:', response.status, detail);
        return false;
    }

    return true;
};

const sendMailSafe = async (mailOptions: nodemailer.SendMailOptions): Promise<SendAttempt> => {
    if (envValue('BREVO_API_KEY')) {
        try {
            const result = await sendViaBrevo(mailOptions);
            if (result.sent) {
                return result;
            }
            if (process.env.NODE_ENV === 'production') {
                return result;
            }
            console.warn('Brevo failed, trying next provider:', result.error);
        } catch (error) {
            console.error('Brevo send failed:', error);
            if (process.env.NODE_ENV === 'production') {
                return { sent: false, error: 'Brevo request failed. Check Render logs.' };
            }
        }
    } else if (process.env.NODE_ENV === 'production') {
        return { sent: false, error: 'BREVO_API_KEY is not set on Render' };
    }

    if (envValue('SENDGRID_API_KEY')) {
        try {
            const sent = await sendViaSendGrid(mailOptions);
            if (sent) {
                return { sent: true };
            }
        } catch (error) {
            console.error('SendGrid send failed:', error);
        }
    }

    if (envValue('RESEND_API_KEY')) {
        try {
            const sent = await sendViaResend(mailOptions);
            if (sent) {
                return { sent: true };
            }
        } catch (error) {
            console.error('Resend send failed:', error);
        }
    }

    if (process.env.NODE_ENV === 'production' || !envValue('EMAIL_USER') || !envValue('EMAIL_PASS')) {
        return { sent: false, error: 'BREVO_API_KEY is not set on Render' };
    }

    try {
        await getTransporter().sendMail({
            ...mailOptions,
            from: getSmtpFrom(),
        });
        return { sent: true };
    } catch (error) {
        console.error('SMTP send failed:', error);
        return { sent: false, error: 'Could not send the verification email' };
    }
};

export const sendVerificationEmail = async (
    email: string,
    name: string,
    token: string
): Promise<SendAttempt> => {
    const clientUrl = process.env.CLIENT_URL || 'http://localhost:5173';
    const verificationLink = `${clientUrl}/verify-email/${token}`;
    const safeName = escapeHtml(name);

    const mailOptions = {
        from: getSmtpFrom(),
        to: email,
        subject: '✉️ Verify Your Email - Student Showcase',
        html: `
<!DOCTYPE html>
<html>
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
</head>
<body style="margin:0;padding:0;background-color:#f4f4f7;font-family:'Segoe UI',Tahoma,Geneva,Verdana,sans-serif;">
    <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f4f7;padding:40px 0;">
        <tr>
            <td align="center">
                <table width="600" cellpadding="0" cellspacing="0" style="background-color:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,0.08);">
                    <!-- Header -->
                    <tr>
                        <td style="background:linear-gradient(135deg,#7c3aed,#ec4899);padding:40px 40px 30px;text-align:center;">
                            <h1 style="color:#ffffff;margin:0;font-size:28px;font-weight:700;">Student Showcase</h1>
                            <p style="color:rgba(255,255,255,0.9);margin:8px 0 0;font-size:14px;">Project Showcase Platform</p>
                        </td>
                    </tr>
                    <!-- Body -->
                    <tr>
                        <td style="padding:40px;">
                            <h2 style="color:#1a1a2e;margin:0 0 16px;font-size:22px;">Welcome, ${safeName}! 👋</h2>
                            <p style="color:#4a4a68;line-height:1.6;margin:0 0 24px;font-size:15px;">
                                Thank you for signing up. Please verify your email address by clicking the button below.
                            </p>
                            <table width="100%" cellpadding="0" cellspacing="0">
                                <tr>
                                    <td align="center" style="padding:8px 0 24px;">
                                        <a href="${verificationLink}" 
                                           style="display:inline-block;background:linear-gradient(135deg,#7c3aed,#ec4899);color:#ffffff;text-decoration:none;padding:14px 40px;border-radius:8px;font-size:16px;font-weight:600;letter-spacing:0.5px;">
                                            Verify My Email
                                        </a>
                                    </td>
                                </tr>
                            </table>
                            <p style="color:#6b6b80;font-size:13px;line-height:1.5;margin:0 0 16px;">
                                If the button doesn't work, copy and paste this link into your browser:
                            </p>
                            <p style="color:#7c3aed;font-size:13px;word-break:break-all;background:#f8f4ff;padding:12px;border-radius:6px;margin:0 0 24px;">
                                ${verificationLink}
                            </p>
                            <p style="color:#6b6b80;font-size:13px;margin:0;">
                                This link expires in <strong>24 hours</strong>.
                            </p>
                        </td>
                    </tr>
                    <!-- Footer -->
                    <tr>
                        <td style="background-color:#f8f8fb;padding:24px 40px;text-align:center;border-top:1px solid #eee;">
                            <p style="color:#9999aa;font-size:12px;margin:0;">
                                If you didn't create an account, please ignore this email.
                            </p>
                        </td>
                    </tr>
                </table>
            </td>
        </tr>
    </table>
</body>
</html>
        `,
    };

    return sendMailSafe(mailOptions);
};

export const sendPasswordResetEmail = async (
    email: string,
    name: string,
    token: string
): Promise<void> => {
    const clientUrl = process.env.CLIENT_URL || 'http://localhost:5173';
    const resetLink = `${clientUrl}/reset-password/${token}`;
    const safeName = escapeHtml(name);

    const mailOptions = {
        from: getSmtpFrom(),
        to: email,
        subject: '🔑 Reset Your Password - Student Showcase',
        html: `
<!DOCTYPE html>
<html>
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
</head>
<body style="margin:0;padding:0;background-color:#f4f4f7;font-family:'Segoe UI',Tahoma,Geneva,Verdana,sans-serif;">
    <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f4f7;padding:40px 0;">
        <tr>
            <td align="center">
                <table width="600" cellpadding="0" cellspacing="0" style="background-color:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,0.08);">
                    <!-- Header -->
                    <tr>
                        <td style="background:linear-gradient(135deg,#7c3aed,#ec4899);padding:40px 40px 30px;text-align:center;">
                            <h1 style="color:#ffffff;margin:0;font-size:28px;font-weight:700;">Student Showcase</h1>
                            <p style="color:rgba(255,255,255,0.9);margin:8px 0 0;font-size:14px;">Password Reset Request</p>
                        </td>
                    </tr>
                    <!-- Body -->
                    <tr>
                        <td style="padding:40px;">
                            <h2 style="color:#1a1a2e;margin:0 0 16px;font-size:22px;">Hi, ${safeName}! 🔐</h2>
                            <p style="color:#4a4a68;line-height:1.6;margin:0 0 24px;font-size:15px;">
                                We received a request to reset your password. Click the button below to set a new password.
                            </p>
                            <table width="100%" cellpadding="0" cellspacing="0">
                                <tr>
                                    <td align="center" style="padding:8px 0 24px;">
                                        <a href="${resetLink}" 
                                           style="display:inline-block;background:linear-gradient(135deg,#7c3aed,#ec4899);color:#ffffff;text-decoration:none;padding:14px 40px;border-radius:8px;font-size:16px;font-weight:600;letter-spacing:0.5px;">
                                            Reset My Password
                                        </a>
                                    </td>
                                </tr>
                            </table>
                            <p style="color:#6b6b80;font-size:13px;line-height:1.5;margin:0 0 16px;">
                                If the button doesn't work, copy and paste this link into your browser:
                            </p>
                            <p style="color:#7c3aed;font-size:13px;word-break:break-all;background:#f8f4ff;padding:12px;border-radius:6px;margin:0 0 24px;">
                                ${resetLink}
                            </p>
                            <p style="color:#6b6b80;font-size:13px;margin:0;">
                                This link expires in <strong>1 hour</strong>.
                            </p>
                        </td>
                    </tr>
                    <!-- Footer -->
                    <tr>
                        <td style="background-color:#f8f8fb;padding:24px 40px;text-align:center;border-top:1px solid #eee;">
                            <p style="color:#9999aa;font-size:12px;margin:0;">
                                If you didn't request a password reset, please ignore this email. Your password will remain unchanged.
                            </p>
                        </td>
                    </tr>
                </table>
            </td>
        </tr>
    </table>
</body>
</html>
        `,
    };

    await sendMailSafe(mailOptions);
};

export const sendProjectSubmittedEmail = async (
    adminEmail: string,
    studentName: string,
    projectName: string
): Promise<void> => {
    const clientUrl = process.env.CLIENT_URL || 'http://localhost:5173';
    const safeStudentName = escapeHtml(studentName);
    const safeProjectName = escapeHtml(projectName);

    const mailOptions = {
        from: getSmtpFrom(),
        to: adminEmail,
        subject: `📋 New Project Submitted - ${safeProjectName}`,
        html: `
<!DOCTYPE html>
<html><head><meta charset="utf-8"></head>
<body style="margin:0;padding:0;background-color:#f4f4f7;font-family:'Segoe UI',Tahoma,Geneva,Verdana,sans-serif;">
    <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f4f7;padding:40px 0;">
        <tr><td align="center">
            <table width="600" cellpadding="0" cellspacing="0" style="background-color:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,0.08);">
                <tr><td style="background:linear-gradient(135deg,#7c3aed,#ec4899);padding:40px;text-align:center;">
                    <h1 style="color:#ffffff;margin:0;font-size:28px;">New Project Submission 📋</h1>
                </td></tr>
                <tr><td style="padding:40px;">
                    <p style="color:#4a4a68;font-size:15px;margin:0 0 8px;"><strong>Student:</strong> ${safeStudentName}</p>
                    <p style="color:#4a4a68;font-size:15px;margin:0 0 24px;"><strong>Project:</strong> ${safeProjectName}</p>
                    <table width="100%"><tr><td align="center">
                        <a href="${clientUrl}/admin/dashboard" style="display:inline-block;background:linear-gradient(135deg,#7c3aed,#ec4899);color:#fff;text-decoration:none;padding:14px 40px;border-radius:8px;font-size:16px;font-weight:600;">Review in Admin Panel</a>
                    </td></tr></table>
                </td></tr>
            </table>
        </td></tr>
    </table>
</body></html>`,
    };
    await sendMailSafe(mailOptions);
};

export const sendProjectApprovalEmail = async (
    studentEmail: string,
    studentName: string,
    projectName: string,
    status: 'approved' | 'rejected',
    remarks?: string
): Promise<void> => {
    const isApproved = status === 'approved';
    const safeStudentName = escapeHtml(studentName);
    const safeProjectName = escapeHtml(projectName);
    const safeRemarks = remarks ? escapeHtml(remarks) : '';

    const mailOptions = {
        from: getSmtpFrom(),
        to: studentEmail,
        subject: `${isApproved ? '✅' : '❌'} Project "${safeProjectName}" ${isApproved ? 'Approved' : 'Rejected'}`,
        html: `
<!DOCTYPE html>
<html><head><meta charset="utf-8"></head>
<body style="margin:0;padding:0;background-color:#f4f4f7;font-family:'Segoe UI',Tahoma,Geneva,Verdana,sans-serif;">
    <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f4f7;padding:40px 0;">
        <tr><td align="center">
            <table width="600" cellpadding="0" cellspacing="0" style="background-color:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,0.08);">
                <tr><td style="background:linear-gradient(135deg,${isApproved ? '#10b981,#059669' : '#ef4444,#dc2626'});padding:40px;text-align:center;">
                    <h1 style="color:#ffffff;margin:0;font-size:28px;">Project ${isApproved ? 'Approved ✅' : 'Rejected ❌'}</h1>
                </td></tr>
                <tr><td style="padding:40px;">
                    <h2 style="color:#1a1a2e;margin:0 0 16px;font-size:22px;">Hi, ${safeStudentName}!</h2>
                    <p style="color:#4a4a68;font-size:15px;margin:0 0 16px;">Your project <strong>"${safeProjectName}"</strong> has been <strong>${isApproved ? 'approved' : 'rejected'}</strong>.</p>
                    ${safeRemarks ? `<p style="color:#4a4a68;font-size:14px;background:#f8f4ff;padding:12px;border-radius:6px;margin:0 0 16px;"><strong>Remarks:</strong> ${safeRemarks}</p>` : ''}
                    <p style="color:#6b6b80;font-size:13px;margin:0;">${isApproved ? 'Your project is now visible on the public browse page!' : 'Please review the remarks and consider re-uploading.'}</p>
                </td></tr>
            </table>
        </td></tr>
    </table>
</body></html>`,
    };
    await sendMailSafe(mailOptions);
};

export const sendProjectAssignedEmail = async (
    instructorEmail: string,
    instructorName: string,
    studentName: string,
    projectName: string
): Promise<void> => {
    const clientUrl = process.env.CLIENT_URL || 'http://localhost:5173';
    const safeInstructorName = escapeHtml(instructorName);
    const safeStudentName = escapeHtml(studentName);
    const safeProjectName = escapeHtml(projectName);

    const mailOptions = {
        from: getSmtpFrom(),
        to: instructorEmail,
        subject: `📚 New Project Assigned - ${safeProjectName}`,
        html: `
<!DOCTYPE html>
<html><head><meta charset="utf-8"></head>
<body style="margin:0;padding:0;background-color:#f4f4f7;font-family:'Segoe UI',Tahoma,Geneva,Verdana,sans-serif;">
    <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f4f7;padding:40px 0;">
        <tr><td align="center">
            <table width="600" cellpadding="0" cellspacing="0" style="background-color:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,0.08);">
                <tr><td style="background:linear-gradient(135deg,#7c3aed,#ec4899);padding:40px;text-align:center;">
                    <h1 style="color:#ffffff;margin:0;font-size:28px;">New Project Assigned 📚</h1>
                </td></tr>
                <tr><td style="padding:40px;">
                    <h2 style="color:#1a1a2e;margin:0 0 16px;font-size:22px;">Hi, ${safeInstructorName}!</h2>
                    <p style="color:#4a4a68;font-size:15px;margin:0 0 8px;"><strong>Project:</strong> ${safeProjectName}</p>
                    <p style="color:#4a4a68;font-size:15px;margin:0 0 24px;"><strong>Student:</strong> ${safeStudentName}</p>
                    <table width="100%"><tr><td align="center">
                        <a href="${clientUrl}/instructor/dashboard" style="display:inline-block;background:linear-gradient(135deg,#7c3aed,#ec4899);color:#fff;text-decoration:none;padding:14px 40px;border-radius:8px;font-size:16px;font-weight:600;">View in Dashboard</a>
                    </td></tr></table>
                </td></tr>
            </table>
        </td></tr>
    </table>
</body></html>`,
    };
    await sendMailSafe(mailOptions);
};

export const sendInstructorApprovalEmail = async (
    email: string,
    name: string
): Promise<void> => {
    const clientUrl = process.env.CLIENT_URL || 'http://localhost:5173';
    const safeName = escapeHtml(name);

    const mailOptions = {
        from: getSmtpFrom(),
        to: email,
        subject: '✅ Your Instructor Account Has Been Approved!',
        html: `
<!DOCTYPE html>
<html><head><meta charset="utf-8"></head>
<body style="margin:0;padding:0;background-color:#f4f4f7;font-family:'Segoe UI',Tahoma,Geneva,Verdana,sans-serif;">
    <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f4f7;padding:40px 0;">
        <tr><td align="center">
            <table width="600" cellpadding="0" cellspacing="0" style="background-color:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,0.08);">
                <tr><td style="background:linear-gradient(135deg,#10b981,#059669);padding:40px;text-align:center;">
                    <h1 style="color:#ffffff;margin:0;font-size:28px;">Account Approved ✅</h1>
                </td></tr>
                <tr><td style="padding:40px;">
                    <h2 style="color:#1a1a2e;margin:0 0 16px;font-size:22px;">Congratulations, ${safeName}! 🎉</h2>
                    <p style="color:#4a4a68;font-size:15px;margin:0 0 16px;">Your instructor account on <strong>Student Showcase</strong> has been approved by the admin.</p>
                    <p style="color:#4a4a68;font-size:15px;margin:0 0 24px;">You can now log in and start managing student projects assigned to you.</p>
                    <table width="100%"><tr><td align="center">
                        <a href="${clientUrl}/login" style="display:inline-block;background:linear-gradient(135deg,#7c3aed,#ec4899);color:#fff;text-decoration:none;padding:14px 40px;border-radius:8px;font-size:16px;font-weight:600;">Log In Now</a>
                    </td></tr></table>
                </td></tr>
                <tr><td style="background-color:#f8f8fb;padding:24px 40px;text-align:center;border-top:1px solid #eee;">
                    <p style="color:#9999aa;font-size:12px;margin:0;">Student Showcase — Project Showcase Platform</p>
                </td></tr>
            </table>
        </td></tr>
    </table>
</body></html>`,
    };
    await sendMailSafe(mailOptions);
};

export const sendInstructorRejectionEmail = async (
    email: string,
    name: string
): Promise<void> => {
    const safeName = escapeHtml(name);

    const mailOptions = {
        from: getSmtpFrom(),
        to: email,
        subject: '❌ Your Instructor Account Registration',
        html: `
<!DOCTYPE html>
<html><head><meta charset="utf-8"></head>
<body style="margin:0;padding:0;background-color:#f4f4f7;font-family:'Segoe UI',Tahoma,Geneva,Verdana,sans-serif;">
    <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f4f7;padding:40px 0;">
        <tr><td align="center">
            <table width="600" cellpadding="0" cellspacing="0" style="background-color:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,0.08);">
                <tr><td style="background:linear-gradient(135deg,#ef4444,#dc2626);padding:40px;text-align:center;">
                    <h1 style="color:#ffffff;margin:0;font-size:28px;">Registration Declined ❌</h1>
                </td></tr>
                <tr><td style="padding:40px;">
                    <h2 style="color:#1a1a2e;margin:0 0 16px;font-size:22px;">Hi, ${safeName}</h2>
                    <p style="color:#4a4a68;font-size:15px;margin:0 0 16px;">We regret to inform you that your instructor account registration on <strong>Student Showcase</strong> has been declined by the admin.</p>
                    <p style="color:#6b6b80;font-size:13px;margin:0;">If you believe this was a mistake, please contact the system administrator.</p>
                </td></tr>
                <tr><td style="background-color:#f8f8fb;padding:24px 40px;text-align:center;border-top:1px solid #eee;">
                    <p style="color:#9999aa;font-size:12px;margin:0;">Student Showcase — Project Showcase Platform</p>
                </td></tr>
            </table>
        </td></tr>
    </table>
</body></html>`,
    };
    await sendMailSafe(mailOptions);
};
