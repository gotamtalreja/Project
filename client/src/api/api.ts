import axios from 'axios';

const api = axios.create({
    baseURL: import.meta.env.VITE_API_URL || '/api',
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
