import { Router } from 'express';
import { body } from 'express-validator';
import { signup, login, getInstructors, googleLogin, verifyEmail, resendVerification, forgotPassword, resetPassword, getPendingInstructors, approveInstructor, rejectInstructor, getMe, logout, updateProfile, changePassword } from '../controllers/auth.controller';
import { validate } from '../middleware/validation.middleware';
import { authMiddleware } from '../middleware/auth.middleware';
import { roleMiddleware } from '../middleware/role.middleware';

const router = Router();

// Validation rules
const signupValidation = [
    body('name').trim().notEmpty().withMessage('Name is required'),
    body('email').isEmail().withMessage('Please provide a valid email'),
    body('password').isLength({ min: 8 }).withMessage('Password must be at least 8 characters long'),
    body('role').isIn(['student', 'instructor']).withMessage('Invalid role'),
    validate
];

const loginValidation = [
    body('email').isEmail().withMessage('Please provide a valid email'),
    body('password').exists().withMessage('Password is required'),
    validate
];

const resendVerificationValidation = [
    body('email').isEmail().withMessage('Please provide a valid email'),
    validate
];

router.post('/signup', signupValidation, signup);
router.post('/login', loginValidation, login);
router.post('/verify-email/:token', verifyEmail);
router.post('/resend-verification', resendVerificationValidation, resendVerification);
router.get('/instructors', getInstructors);
router.post('/google', [
    body('token').notEmpty().withMessage('Google ID token is required'),
    validate
], googleLogin);
router.get('/me', authMiddleware, getMe);
router.put('/profile', authMiddleware, [
    body('name').trim().notEmpty().withMessage('Name is required').isLength({ min: 2 }).withMessage('Name must be at least 2 characters'),
    validate
], updateProfile);
router.put('/password', authMiddleware, [
    body('newPassword').isLength({ min: 8 }).withMessage('New password must be at least 8 characters long'),
    validate
], changePassword);
router.post('/logout', logout);

// Password reset routes
const forgotPasswordValidation = [
    body('email').isEmail().withMessage('Please provide a valid email'),
    validate
];

const resetPasswordValidation = [
    body('password').isLength({ min: 8 }).withMessage('Password must be at least 8 characters long'),
    validate
];

router.post('/forgot-password', forgotPasswordValidation, forgotPassword);
router.post('/reset-password/:token', resetPasswordValidation, resetPassword);

// Admin routes
router.get('/admin/pending-instructors', authMiddleware, roleMiddleware('admin'), getPendingInstructors);
router.put('/admin/approve-instructor/:id', authMiddleware, roleMiddleware('admin'), approveInstructor);
router.delete('/admin/reject-instructor/:id', authMiddleware, roleMiddleware('admin'), rejectInstructor);

export default router;
