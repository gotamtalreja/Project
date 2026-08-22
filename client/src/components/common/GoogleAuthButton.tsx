import React from 'react';
import { GoogleLogin } from '@react-oauth/google';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../ui/toast';
import { useNavigate } from 'react-router-dom';

interface GoogleAuthButtonProps {
    text: string;
    role?: 'student' | 'instructor';
}

const GoogleAuthButton: React.FC<GoogleAuthButtonProps> = ({ text, role }) => {
    const { googleLogin } = useAuth();
    const { showToast } = useToast();
    const navigate = useNavigate();
    const [isLoading, setIsLoading] = React.useState(false);

    const dashboardFor = (userRole: string) => {
        if (userRole === 'admin') return '/admin/dashboard';
        if (userRole === 'instructor') return '/instructor/dashboard';
        return '/dashboard';
    };

    return (
        <div className={isLoading ? 'pointer-events-none opacity-70' : ''}>
            <GoogleLogin
                text={role ? 'signup_with' : 'signin_with'}
                onSuccess={async (credentialResponse) => {
                    if (!credentialResponse.credential) {
                        showToast('error', 'Google authentication failed');
                        return;
                    }
                    try {
                        setIsLoading(true);
                        const user = await googleLogin(credentialResponse.credential, role);
                        showToast('success', role ? 'Account created successfully!' : 'Login successful!');
                        navigate(dashboardFor(user.role));
                    } catch (error: unknown) {
                        const message = error instanceof Error ? error.message : 'Google authentication failed';
                        showToast('error', message);
                    } finally {
                        setIsLoading(false);
                    }
                }}
                onError={() => {
                    showToast('error', 'Google Authentication Failed');
                    setIsLoading(false);
                }}
            />
            <p className="sr-only">{text}</p>
        </div>
    );
};

export default GoogleAuthButton;
