import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { authAPI, LoginData, SignupData, AuthUser } from '../api/auth.api';

interface AuthContextType {
    user: AuthUser | null;
    isAuthenticated: boolean;
    isLoading: boolean;
    login: (data: LoginData) => Promise<AuthUser>;
    signup: (data: SignupData) => Promise<{ needsVerification: boolean; message: string; user?: AuthUser; pendingApproval?: boolean }>;
    googleLogin: (token: string, role?: string) => Promise<AuthUser>;
    logout: () => Promise<void>;
    updateProfile: (name: string) => Promise<AuthUser>;
    changePassword: (data: { currentPassword?: string; newPassword: string }) => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
    const [user, setUser] = useState<AuthUser | null>(null);
    const [isLoading, setIsLoading] = useState(true);

    useEffect(() => {
        const loadUser = async () => {
            try {
                const current = await authAPI.getMe();
                setUser(current);
            } catch {
                setUser(null);
            } finally {
                setIsLoading(false);
            }
        };

        loadUser();
    }, []);

    const login = async (data: LoginData): Promise<AuthUser> => {
        try {
            const response = await authAPI.login(data);
            const nextUser = response.data.user;
            setUser(nextUser);
            return nextUser;
        } catch (error: any) {
            const errorData = error.response?.data;
            if (errorData?.needsVerification) {
                const err = new Error(errorData.message || 'Please verify your email');
                (err as any).needsVerification = true;
                (err as any).email = errorData.email;
                throw err;
            }
            if (errorData?.pendingApproval) {
                const err = new Error(errorData.message || 'Account pending admin approval');
                (err as any).pendingApproval = true;
                throw err;
            }
            throw new Error(error.response?.data?.message || 'Login failed');
        }
    };

    const signup = async (data: SignupData): Promise<{ needsVerification: boolean; message: string; user?: AuthUser; pendingApproval?: boolean }> => {
        try {
            const response = await authAPI.signup(data);
            const nextUser = response.data?.user;
            if (nextUser) {
                setUser(nextUser);
            }
            return {
                needsVerification: Boolean(response.needsVerification),
                message: response.message,
                user: nextUser,
                pendingApproval: response.pendingApproval,
            };
        } catch (error: any) {
            throw new Error(error.response?.data?.message || 'Signup failed');
        }
    };

    const googleLogin = async (token: string, role?: string): Promise<AuthUser> => {
        try {
            const response = await authAPI.googleLogin(token, role);
            const nextUser = response.data.user;
            setUser(nextUser);
            return nextUser;
        } catch (error: any) {
            throw new Error(error.response?.data?.message || 'Google login failed');
        }
    };

    const logout = async () => {
        try {
            await authAPI.logout();
        } catch {
            // Cookie may already be gone
        }
        setUser(null);
    };

    const updateProfile = async (name: string): Promise<AuthUser> => {
        try {
            const nextUser = await authAPI.updateProfile(name);
            setUser(nextUser);
            return nextUser;
        } catch (error: any) {
            throw new Error(error.response?.data?.message || 'Failed to update profile');
        }
    };

    const changePassword = async (data: { currentPassword?: string; newPassword: string }): Promise<void> => {
        try {
            const result = await authAPI.changePassword(data);
            setUser(result.user);
        } catch (error: any) {
            throw new Error(error.response?.data?.message || 'Failed to update password');
        }
    };

    const value = {
        user,
        isAuthenticated: !!user,
        isLoading,
        login,
        signup,
        googleLogin,
        logout,
        updateProfile,
        changePassword,
    };

    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => {
    const context = useContext(AuthContext);
    if (context === undefined) {
        throw new Error('useAuth must be used within an AuthProvider');
    }
    return context;
};
