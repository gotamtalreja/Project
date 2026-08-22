import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import User from '../models/User';
import { AUTH_COOKIE_NAME } from '../utils/auth-cookie';

export interface AuthRequest extends Request {
    user?: {
        id: string;
        role: string;
    };
}

const readToken = (req: Request): string | undefined => {
    const bearer = req.header('Authorization');
    if (bearer?.startsWith('Bearer ')) {
        return bearer.slice(7);
    }
    const cookieToken = req.cookies?.[AUTH_COOKIE_NAME];
    if (typeof cookieToken === 'string' && cookieToken.length > 0) {
        return cookieToken;
    }
    return undefined;
};

const attachUser = async (req: AuthRequest, token: string): Promise<boolean> => {
    const jwtSecret = process.env.JWT_SECRET;
    if (!jwtSecret) {
        return false;
    }

    const decoded = jwt.verify(token, jwtSecret) as { id: string; role?: string };
    const user = await User.findById(decoded.id).select('role isVerified isApproved');

    if (!user) {
        return false;
    }

    if (user.role === 'instructor' && !user.isApproved) {
        return false;
    }

    req.user = {
        id: user._id.toString(),
        role: user.role,
    };
    return true;
};

export const authMiddleware = async (
    req: AuthRequest,
    res: Response,
    next: NextFunction
): Promise<void> => {
    try {
        const token = readToken(req);

        if (!token) {
            res.status(401).json({
                success: false,
                message: 'Access denied. No token provided.',
            });
            return;
        }

        if (!process.env.JWT_SECRET) {
            res.status(500).json({
                success: false,
                message: 'Server configuration error.',
            });
            return;
        }

        const ok = await attachUser(req, token);
        if (!ok) {
            res.status(401).json({
                success: false,
                message: 'Invalid token.',
            });
            return;
        }

        next();
    } catch (error) {
        res.status(401).json({
            success: false,
            message: 'Invalid token.',
        });
    }
};

export const optionalAuthMiddleware = async (
    req: AuthRequest,
    res: Response,
    next: NextFunction
): Promise<void> => {
    try {
        const token = readToken(req);
        if (token && process.env.JWT_SECRET) {
            await attachUser(req, token);
        }
    } catch {
        // Ignore invalid tokens on public routes
    }
    next();
};
