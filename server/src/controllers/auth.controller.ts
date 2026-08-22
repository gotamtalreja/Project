import { Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { OAuth2Client } from 'google-auth-library';
import User from '../models/User';
import { sendVerificationEmail, sendPasswordResetEmail, sendInstructorApprovalEmail, sendInstructorRejectionEmail } from '../services/email.service';
import { AuthRequest } from '../middleware/auth.middleware';
import { createNotification } from './notification.controller';
import { setAuthCookie, clearAuthCookie } from '../utils/auth-cookie';
import { publicErrorMessage } from '../utils/errors';

const ALLOWED_EMAIL_DOMAIN = process.env.ALLOWED_EMAIL_DOMAIN || '@iba-suk.edu.pk';

const configuredAdminEmails = new Set(
    [
        process.env.ADMIN_EMAIL,
        'gotamkumar.bscsf23@iba-suk.edu.pk',
    ]
        .flatMap((value) => (value || '').split(','))
        .map((email) => email.trim().toLowerCase())
        .filter(Boolean)
);

const ensureConfiguredAdmin = async <T extends { email: string; role: string; isVerified?: boolean; isApproved?: boolean; save: () => Promise<unknown> }>(
    user: T
): Promise<T> => {
    if (!configuredAdminEmails.has(user.email.toLowerCase())) {
        return user;
    }

    let changed = false;
    if (user.role !== 'admin') {
        user.role = 'admin';
        changed = true;
    }
    if (user.isVerified === false) {
        user.isVerified = true;
        changed = true;
    }
    if (user.isApproved === false) {
        user.isApproved = true;
        changed = true;
    }
    if (changed) {
        await user.save();
    }
    return user;
};

const generateToken = (id: string): string => {
    const jwtSecret = process.env.JWT_SECRET;
    if (!jwtSecret) {
        throw new Error('JWT_SECRET environment variable is required');
    }
    return jwt.sign({ id }, jwtSecret, { expiresIn: '1d' });
};

const toAuthUser = (user: { _id: unknown; name: string; email: string; role: string; avatar?: string; password?: string }) => ({
    id: user._id,
    name: user.name,
    email: user.email,
    role: user.role,
    avatar: user.avatar,
    hasPassword: Boolean(user.password),
});

const issueSession = (res: Response, user: { _id: unknown; name: string; email: string; role: string; avatar?: string }) => {
    const token = generateToken(String(user._id));
    setAuthCookie(res, token);
    return toAuthUser(user);
};

const verifyGoogleIdToken = async (idToken: string) => {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    if (!clientId) {
        throw new Error('GOOGLE_CLIENT_ID is not configured');
    }
    const client = new OAuth2Client(clientId);
    const ticket = await client.verifyIdToken({ idToken, audience: clientId });
    const payload = ticket.getPayload();
    if (!payload?.email || !payload.sub) {
        throw new Error('Invalid Google token');
    }
    return {
        email: payload.email,
        name: payload.name || 'User',
        picture: payload.picture,
        sub: payload.sub,
    };
};

// @desc    Register a new user
// @route   POST /api/auth/signup
// @access  Public
export const signup = async (req: Request, res: Response): Promise<void> => {
    try {
        const { name, email, password, role } = req.body;

        // Validate email domain
        if (!email || !email.toLowerCase().endsWith(ALLOWED_EMAIL_DOMAIN)) {
            res.status(400).json({
                success: false,
                message: `Only university emails (${ALLOWED_EMAIL_DOMAIN}) are allowed to register`
            });
            return;
        }

        // Check if user already exists
        const existingUser = await User.findOne({ email });
        if (existingUser) {
            // If user exists but is not verified, allow re-registration
            if (!existingUser.isVerified) {
                existingUser.name = name;
                if (password) {
                    existingUser.password = password;
                }
                const token = existingUser.generateVerificationToken();
                await existingUser.save();

                const emailed = await sendVerificationEmail(email, existingUser.name, token);
                if (!emailed) {
                    res.status(200).json({
                        success: true,
                        message: 'Account saved, but the verification email could not be sent. On Render, add SENDGRID_API_KEY after verifying your Gmail as a Single Sender.',
                        needsVerification: true
                    });
                    return;
                }

                res.status(200).json({
                    success: true,
                    message: 'Verification email resent. Please check your inbox.',
                    needsVerification: true
                });
                return;
            }

            res.status(400).json({
                success: false,
                message: 'User already exists with this email'
            });
            return;
        }

        // Create new user (unverified, instructors need admin approval)
        const user = await User.create({
            name,
            email,
            password,
            role,
            isVerified: false,
            isApproved: role === 'instructor' ? false : true
        });

        // Generate verification token
        const token = user.generateVerificationToken();
        await user.save();

        const emailed = await sendVerificationEmail(email, name, token);
        if (!emailed) {
            res.status(201).json({
                success: true,
                message: 'Account created, but the verification email could not be sent. On Render, add SENDGRID_API_KEY after verifying your Gmail as a Single Sender.',
                needsVerification: true
            });
            return;
        }

        res.status(201).json({
            success: true,
            message: 'Account created! Please check your email to verify your account.',
            needsVerification: true
        });
    } catch (error: unknown) {
        console.error('Signup error:', error);
        res.status(500).json({
            success: false,
            message: publicErrorMessage(error, 'Server error during signup')
        });
    }
};

// @desc    Verify email
// @route   GET /api/auth/verify-email/:token
// @access  Public
export const verifyEmail = async (req: Request, res: Response): Promise<void> => {
    try {
        const { token } = req.params;

        // Hash the token to compare with stored hash
        const hashedToken = crypto.createHash('sha256').update(token).digest('hex');

        const user = await User.findOne({
            verificationToken: hashedToken,
            verificationTokenExpires: { $gt: new Date() }
        });

        if (!user) {
            res.status(400).json({
                success: false,
                message: 'Invalid or expired verification token'
            });
            return;
        }

        // Mark user as verified
        user.isVerified = true;
        user.verificationToken = undefined;
        user.verificationTokenExpires = undefined;
        await user.save();

        // If instructor verified, notify admins for approval
        if (user.role === 'instructor') {
            try {
                const admins = await User.find({ role: 'admin' });
                for (const admin of admins) {
                    await createNotification(
                        admin._id.toString(),
                        'new_instructor',
                        'New Instructor Registration',
                        `${user.name} (${user.email}) has verified their email and is awaiting approval.`,
                        user._id.toString()
                    );
                }
            } catch (notifError) {
                console.error('Failed to create instructor notification:', notifError);
            }
        }

        res.status(200).json({
            success: true,
            message: 'Email verified successfully! You can now log in.'
        });
    } catch (error: unknown) {
        console.error('Email verification error:', error);
        res.status(500).json({
            success: false,
            message: publicErrorMessage(error, 'Server error during email verification')
        });
    }
};

// @desc    Resend verification email
// @route   POST /api/auth/resend-verification
// @access  Public
export const resendVerification = async (req: Request, res: Response): Promise<void> => {
    try {
        const { email } = req.body;

        const user = await User.findOne({ email });

        if (!user) {
            // Don't reveal if user exists or not
            res.status(200).json({
                success: true,
                message: 'If an account with that email exists, a verification email has been sent.'
            });
            return;
        }

        if (user.isVerified) {
            res.status(400).json({
                success: false,
                message: 'This email is already verified'
            });
            return;
        }

        // Generate new verification token
        const token = user.generateVerificationToken();
        await user.save();

        const emailed = await sendVerificationEmail(email, user.name, token);
        if (!emailed) {
            res.status(500).json({
                success: false,
                message: 'Could not send the verification email. On Render, add SENDGRID_API_KEY after verifying your Gmail as a Single Sender.'
            });
            return;
        }

        res.status(200).json({
            success: true,
            message: 'Verification email sent. Please check your inbox.'
        });
    } catch (error: unknown) {
        console.error('Resend verification error:', error);
        res.status(500).json({
            success: false,
            message: publicErrorMessage(error, 'Server error during resend verification')
        });
    }
};

// @desc    Login user
// @route   POST /api/auth/login
// @access  Public
export const login = async (req: Request, res: Response): Promise<void> => {
    try {
        const { email, password } = req.body;

        // Find user and include password field
        const user = await User.findOne({ email }).select('+password');
        if (user) {
            await ensureConfiguredAdmin(user);
        }

        if (!user) {
            res.status(401).json({
                success: false,
                message: 'Invalid email or password'
            });
            return;
        }

        // Check if email is verified
        if (!user.isVerified) {
            res.status(403).json({
                success: false,
                message: 'Please verify your email before logging in',
                needsVerification: true,
                email: user.email
            });
            return;
        }

        // Check if instructor is approved
        if (user.role === 'instructor' && !user.isApproved) {
            res.status(403).json({
                success: false,
                message: 'Your instructor account is pending admin approval. You will be notified once approved.',
                pendingApproval: true
            });
            return;
        }

        // Check password
        const isPasswordCorrect = await user.comparePassword(password);

        if (!isPasswordCorrect) {
            res.status(401).json({
                success: false,
                message: 'Invalid email or password'
            });
            return;
        }

        const authUser = issueSession(res, user);

        res.status(200).json({
            success: true,
            message: 'Login successful',
            data: {
                user: authUser
            }
        });
    } catch (error: unknown) {
        console.error('Login error:', error);
        res.status(500).json({
            success: false,
            message: publicErrorMessage(error, 'Server error during login')
        });
    }
};

// @desc    Get all instructors (for dropdown in project upload)
// @route   GET /api/auth/instructors
// @access  Public
export const getInstructors = async (req: Request, res: Response): Promise<void> => {
    try {
        const instructors = await User.find({ role: 'instructor', isVerified: true, isApproved: true }).select('name');

        res.status(200).json({
            success: true,
            data: instructors
        });
    } catch (error: unknown) {
        console.error('Get instructors error:', error);
        res.status(500).json({
            success: false,
            message: publicErrorMessage(error, 'Server error fetching instructors')
        });
    }
};

// @desc    Google Login
// @route   POST /api/auth/google
// @access  Public
export const googleLogin = async (req: Request, res: Response): Promise<void> => {
    try {
        const { token, role } = req.body;

        if (!token || typeof token !== 'string') {
            res.status(400).json({
                success: false,
                message: 'Google ID token is required'
            });
            return;
        }

        const { name, email, picture, sub } = await verifyGoogleIdToken(token);

        if (!email.toLowerCase().endsWith(ALLOWED_EMAIL_DOMAIN)) {
            res.status(400).json({
                success: false,
                message: `Only university emails (${ALLOWED_EMAIL_DOMAIN}) are allowed to register`
            });
            return;
        }

        let user = await User.findOne({ email }).select('+password');

        if (user) {
            if (!user.googleId) {
                user.googleId = sub;
                if (picture && !user.avatar) user.avatar = picture;
                user.isVerified = true;
                await user.save();
            }

            await ensureConfiguredAdmin(user);

            if (user.role === 'instructor' && !user.isApproved) {
                res.status(403).json({
                    success: false,
                    message: 'Your instructor account is pending admin approval. You will be notified once approved.',
                    pendingApproval: true
                });
                return;
            }
        } else {
            const assignedRole = (role === 'instructor') ? 'instructor' : 'student';
            user = await User.create({
                name,
                email,
                role: assignedRole,
                googleId: sub,
                avatar: picture,
                isVerified: true,
                isApproved: assignedRole === 'instructor' ? false : true,
            });
            await ensureConfiguredAdmin(user);

            if (user.role === 'instructor' && !user.isApproved) {
                try {
                    const admins = await User.find({ role: 'admin' });
                    for (const admin of admins) {
                        await createNotification(
                            admin._id.toString(),
                            'new_instructor',
                            'New Instructor Registration',
                            `${name} (${email}) registered via Google and is awaiting approval.`,
                            user._id.toString()
                        );
                    }
                } catch (notifError) {
                    console.error('Failed to create instructor notification:', notifError);
                }

                res.status(200).json({
                    success: false,
                    message: 'Your instructor account is pending admin approval. You will be notified once approved.',
                    pendingApproval: true
                });
                return;
            }
        }

        const authUser = issueSession(res, user);

        res.status(200).json({
            success: true,
            message: 'Google login successful',
            data: {
                user: authUser
            }
        });
    } catch (error: unknown) {
        console.error('Google login error:', error);
        res.status(401).json({
            success: false,
            message: 'Google authentication failed'
        });
    }
};

export const getMe = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const user = await User.findById(req.user!.id).select('+password');
        if (!user) {
            res.status(401).json({
                success: false,
                message: 'User not found'
            });
            return;
        }

        await ensureConfiguredAdmin(user);

        res.status(200).json({
            success: true,
            data: {
                user: toAuthUser(user)
            }
        });
    } catch (error: unknown) {
        console.error('Get me error:', error);
        res.status(500).json({
            success: false,
            message: publicErrorMessage(error, 'Server error fetching profile')
        });
    }
};

export const updateProfile = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
        if (name.length < 2) {
            res.status(400).json({
                success: false,
                message: 'Name must be at least 2 characters long'
            });
            return;
        }

        const user = await User.findById(req.user!.id).select('+password');
        if (!user) {
            res.status(401).json({
                success: false,
                message: 'User not found'
            });
            return;
        }

        user.name = name;
        await user.save();

        res.status(200).json({
            success: true,
            message: 'Profile updated',
            data: {
                user: toAuthUser(user)
            }
        });
    } catch (error: unknown) {
        console.error('Update profile error:', error);
        res.status(500).json({
            success: false,
            message: publicErrorMessage(error, 'Server error updating profile')
        });
    }
};

export const changePassword = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
        const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

        if (newPassword.length < 8) {
            res.status(400).json({
                success: false,
                message: 'New password must be at least 8 characters long'
            });
            return;
        }

        const user = await User.findById(req.user!.id).select('+password googleId');
        if (!user) {
            res.status(401).json({
                success: false,
                message: 'User not found'
            });
            return;
        }

        if (user.password) {
            if (!currentPassword) {
                res.status(400).json({
                    success: false,
                    message: 'Current password is required'
                });
                return;
            }
            const matches = await user.comparePassword(currentPassword);
            if (!matches) {
                res.status(400).json({
                    success: false,
                    message: 'Current password is incorrect'
                });
                return;
            }
        }

        user.password = newPassword;
        await user.save();

        res.status(200).json({
            success: true,
            message: user.googleId && !currentPassword ? 'Password added' : 'Password updated',
            data: {
                user: toAuthUser(user)
            }
        });
    } catch (error: unknown) {
        console.error('Change password error:', error);
        res.status(500).json({
            success: false,
            message: publicErrorMessage(error, 'Server error changing password')
        });
    }
};

export const logout = async (_req: Request, res: Response): Promise<void> => {
    clearAuthCookie(res);
    res.status(200).json({
        success: true,
        message: 'Logged out'
    });
};

// @desc    Forgot password - send reset email
// @route   POST /api/auth/forgot-password
// @access  Public
export const forgotPassword = async (req: Request, res: Response): Promise<void> => {
    try {
        const { email } = req.body;

        const user = await User.findOne({ email });

        if (!user) {
            // Don't reveal if user exists or not
            res.status(200).json({
                success: true,
                message: 'If an account with that email exists, a password reset link has been sent.'
            });
            return;
        }

        if (user.googleId && !user.password) {
            res.status(400).json({
                success: false,
                message: 'This account uses Google Sign-In. Please login with Google.'
            });
            return;
        }

        // Generate password reset token
        const token = user.generatePasswordResetToken();
        await user.save();

        // Send password reset email
        await sendPasswordResetEmail(email, user.name, token);

        res.status(200).json({
            success: true,
            message: 'If an account with that email exists, a password reset link has been sent.'
        });
    } catch (error: unknown) {
        console.error('Forgot password error:', error);
        res.status(500).json({
            success: false,
            message: publicErrorMessage(error, 'Server error during forgot password')
        });
    }
};

// @desc    Reset password with token
// @route   POST /api/auth/reset-password/:token
// @access  Public
export const resetPassword = async (req: Request, res: Response): Promise<void> => {
    try {
        const { token } = req.params;
        const { password } = req.body;

        // Hash the token to compare with stored hash
        const hashedToken = crypto.createHash('sha256').update(token).digest('hex');

        const user = await User.findOne({
            passwordResetToken: hashedToken,
            passwordResetExpires: { $gt: new Date() }
        });

        if (!user) {
            res.status(400).json({
                success: false,
                message: 'Invalid or expired password reset token'
            });
            return;
        }

        // Set new password
        user.password = password;
        user.passwordResetToken = undefined;
        user.passwordResetExpires = undefined;
        await user.save();

        res.status(200).json({
            success: true,
            message: 'Password reset successful! You can now log in with your new password.'
        });
    } catch (error: unknown) {
        console.error('Reset password error:', error);
        res.status(500).json({
            success: false,
            message: publicErrorMessage(error, 'Server error during password reset')
        });
    }
};

// @desc    Get pending instructors (admin)
// @route   GET /api/auth/admin/pending-instructors
// @access  Private (Admin)
export const getPendingInstructors = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const instructors = await User.find({
            role: 'instructor',
            isVerified: true,
            isApproved: false
        }).select('name email createdAt');

        res.status(200).json({
            success: true,
            count: instructors.length,
            data: instructors
        });
    } catch (error: unknown) {
        console.error('Get pending instructors error:', error);
        res.status(500).json({
            success: false,
            message: publicErrorMessage(error, 'Server error fetching pending instructors')
        });
    }
};

// @desc    Approve instructor (admin)
// @route   PUT /api/auth/admin/approve-instructor/:id
// @access  Private (Admin)
export const approveInstructor = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { id } = req.params;

        const instructor = await User.findById(id);

        if (!instructor || instructor.role !== 'instructor') {
            res.status(404).json({
                success: false,
                message: 'Instructor not found'
            });
            return;
        }

        if (instructor.isApproved) {
            res.status(400).json({
                success: false,
                message: 'Instructor is already approved'
            });
            return;
        }

        instructor.isApproved = true;
        await instructor.save();

        // Send approval email to instructor
        try {
            await sendInstructorApprovalEmail(instructor.email, instructor.name);
        } catch (emailError) {
            console.error('Failed to send instructor approval email:', emailError);
        }

        // Notify instructor of approval (in-app)
        try {
            await createNotification(
                instructor._id.toString(),
                'project_approved',
                'Account Approved',
                'Your instructor account has been approved! You can now log in.',
                instructor._id.toString()
            );
        } catch (notifError) {
            console.error('Failed to create approval notification:', notifError);
        }

        res.status(200).json({
            success: true,
            message: `Instructor ${instructor.name} approved successfully`,
            data: {
                id: instructor._id,
                name: instructor.name,
                email: instructor.email
            }
        });
    } catch (error: unknown) {
        console.error('Approve instructor error:', error);
        res.status(500).json({
            success: false,
            message: publicErrorMessage(error, 'Server error approving instructor')
        });
    }
};

// @desc    Reject instructor (admin) — deletes the account
// @route   DELETE /api/auth/admin/reject-instructor/:id
// @access  Private (Admin)
export const rejectInstructor = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { id } = req.params;

        const instructor = await User.findById(id);

        if (!instructor || instructor.role !== 'instructor') {
            res.status(404).json({
                success: false,
                message: 'Instructor not found'
            });
            return;
        }

        if (instructor.isApproved) {
            res.status(400).json({
                success: false,
                message: 'Cannot reject an already approved instructor'
            });
            return;
        }

        const instructorName = instructor.name;
        const instructorEmail = instructor.email;

        // Delete the instructor account
        await User.findByIdAndDelete(id);

        // Send rejection email
        try {
            await sendInstructorRejectionEmail(instructorEmail, instructorName);
        } catch (emailError) {
            console.error('Failed to send instructor rejection email:', emailError);
        }

        res.status(200).json({
            success: true,
            message: `Instructor ${instructorName} has been rejected and removed`
        });
    } catch (error: unknown) {
        console.error('Reject instructor error:', error);
        res.status(500).json({
            success: false,
            message: publicErrorMessage(error, 'Server error rejecting instructor')
        });
    }
};
