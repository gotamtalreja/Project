import axios from 'axios';

const apiBaseUrl = import.meta.env.VITE_API_URL || '/api';

if (import.meta.env.PROD && !import.meta.env.VITE_API_URL) {
    console.error(
        'VITE_API_URL is missing. Set it on Vercel to https://YOUR-RENDER-URL/api and redeploy.'
    );
}

const api = axios.create({
    baseURL: apiBaseUrl,
    withCredentials: true,
    headers: {
        'Content-Type': 'application/json',
    },
});

const skipAuthRedirect = (url?: string): boolean => {
    if (!url) return false;
    return [
        '/auth/login',
        '/auth/signup',
        '/auth/google',
        '/auth/me',
        '/auth/forgot-password',
        '/auth/reset-password',
        '/auth/resend-verification',
        '/auth/verify-email',
        '/auth/logout',
    ].some((path) => url.includes(path));
};

api.interceptors.response.use(
    (response) => response,
    (error) => {
        if (error.response?.status === 401 && !skipAuthRedirect(error.config?.url)) {
            window.location.href = '/login';
        }
        return Promise.reject(error);
    }
);

export default api;
