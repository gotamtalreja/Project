import { CookieOptions, Response } from 'express';

export const AUTH_COOKIE_NAME = 'token';
const MAX_AGE_MS = 24 * 60 * 60 * 1000; // 1 day

const cookieOptions = (): CookieOptions => {
    const isProd = process.env.NODE_ENV === 'production';
    return {
        httpOnly: true,
        secure: isProd,
        sameSite: isProd ? 'none' : 'lax',
        maxAge: MAX_AGE_MS,
        path: '/',
    };
};

export const setAuthCookie = (res: Response, token: string): void => {
    res.cookie(AUTH_COOKIE_NAME, token, cookieOptions());
};

export const clearAuthCookie = (res: Response): void => {
    res.clearCookie(AUTH_COOKIE_NAME, cookieOptions());
};
