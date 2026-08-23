import express, { Application, Request, Response, NextFunction } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import cookieParser from 'cookie-parser';
import dotenv from 'dotenv';
import connectDB from './config/database';
import authRoutes from './routes/auth.routes';
import projectRoutes from './routes/project.routes';
import notificationRoutes from './routes/notification.routes';

dotenv.config();

if (!process.env.JWT_SECRET) {
    console.error('JWT_SECRET environment variable is required');
    process.exit(1);
}

const app: Application = express();

if (process.env.NODE_ENV === 'production') {
    app.set('trust proxy', 1);
}

connectDB();

app.use(helmet({
    // Required for Vercel (frontend) → Render (API) cross-origin fetches
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
}));

const healthHandler = (_req: Request, res: Response) => {
    res.status(200).json({
        success: true,
        status: 'ok',
        message: 'Server is running',
        timestamp: new Date().toISOString(),
    });
};

// Registered before CORS so uptime monitors can ping without an Origin header
app.get('/health', healthHandler);
app.get('/api/health', healthHandler);

const allowedOrigins = new Set(
    (process.env.CLIENT_URL || 'http://localhost:5173')
        .split(',')
        .map((origin) => origin.trim().replace(/\/+$/, ''))
        .filter(Boolean)
);

app.use(cors({
    origin: (origin, callback) => {
        if (!origin || allowedOrigins.has(origin)) {
            callback(null, true);
            return;
        }
        callback(new Error(`Origin ${origin} not allowed by CORS`));
    },
    credentials: true,
}));
app.use(cookieParser());
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

const generalLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 400,
    skip: (req) => req.path === '/health' || req.path === '/api/health' || req.path.startsWith('/api/notifications'),
    message: { success: false, message: 'Too many requests, please try again later.' }
});
app.use(generalLimiter);

const notificationLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 400,
    message: { success: false, message: 'Too many requests, please try again later.' }
});
app.use('/api/notifications', notificationLimiter);

const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    message: { success: false, message: 'Too many authentication attempts, please try again later.' }
});
app.use('/api/auth/login', authLimiter);
app.use('/api/auth/signup', authLimiter);
app.use('/api/auth/google', authLimiter);
app.use('/api/auth/forgot-password', authLimiter);
app.use('/api/auth/resend-verification', authLimiter);
app.use('/api/auth/password', authLimiter);

app.use('/api/auth', authRoutes);
app.use('/api/projects', projectRoutes);
app.use('/api/notifications', notificationRoutes);

app.use((req: Request, res: Response) => {
    res.status(404).json({
        success: false,
        message: 'Route not found'
    });
});

app.use((err: any, req: Request, res: Response, next: NextFunction) => {
    console.error('Error:', err);

    if (err.name === 'CastError') {
        res.status(404).json({
            success: false,
            message: 'Resource not found'
        });
        return;
    }

    if (err.name === 'ValidationError') {
        res.status(400).json({
            success: false,
            message: err.message || 'Validation failed'
        });
        return;
    }

    const isDev = process.env.NODE_ENV === 'development';
    res.status(err.status || 500).json({
        success: false,
        message: isDev ? (err.message || 'Internal server error') : 'Internal server error',
        ...(isDev && { stack: err.stack })
    });
});

const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
    console.log(`Environment: ${process.env.NODE_ENV || 'development'}`);
});

export default app;
