import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { Loader2, Lock, Mail, User } from 'lucide-react';
import Layout from '../components/layout/Layout';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/ui/toast';

const ProfilePage: React.FC = () => {
    const { user, updateProfile, changePassword } = useAuth();
    const { showToast } = useToast();

    const [name, setName] = useState(user?.name || '');
    const [savingName, setSavingName] = useState(false);

    const [currentPassword, setCurrentPassword] = useState('');
    const [newPassword, setNewPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [savingPassword, setSavingPassword] = useState(false);

    const hasPassword = Boolean(user?.hasPassword);

    const handleNameSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        const nextName = name.trim();
        if (nextName.length < 2) {
            showToast('error', 'Name must be at least 2 characters');
            return;
        }
        if (nextName === user?.name) {
            showToast('info', 'Name is already up to date');
            return;
        }

        setSavingName(true);
        try {
            await updateProfile(nextName);
            showToast('success', 'Name updated');
        } catch (error: any) {
            showToast('error', error.message || 'Failed to update name');
        } finally {
            setSavingName(false);
        }
    };

    const handlePasswordSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (newPassword.length < 8) {
            showToast('error', 'New password must be at least 8 characters');
            return;
        }
        if (newPassword !== confirmPassword) {
            showToast('error', 'New passwords do not match');
            return;
        }
        if (hasPassword && !currentPassword) {
            showToast('error', 'Current password is required');
            return;
        }

        setSavingPassword(true);
        try {
            await changePassword({
                currentPassword: hasPassword ? currentPassword : undefined,
                newPassword,
            });
            setCurrentPassword('');
            setNewPassword('');
            setConfirmPassword('');
            showToast('success', hasPassword ? 'Password updated' : 'Password added');
        } catch (error: any) {
            showToast('error', error.message || 'Failed to update password');
        } finally {
            setSavingPassword(false);
        }
    };

    return (
        <Layout>
            <div className="container mx-auto px-4 py-8 max-w-2xl">
                <motion.div
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.4 }}
                    className="space-y-6"
                >
                    <div>
                        <h1 className="text-4xl font-bold mb-2">Account settings</h1>
                        <p className="text-muted-foreground">Update your name or password. Email cannot be changed.</p>
                    </div>

                    <Card>
                        <CardHeader>
                            <CardTitle>Profile</CardTitle>
                            <CardDescription>Your university email stays the same.</CardDescription>
                        </CardHeader>
                        <CardContent>
                            <form onSubmit={handleNameSubmit} className="space-y-4">
                                <div className="space-y-2">
                                    <label htmlFor="email" className="text-sm font-medium">Email</label>
                                    <div className="relative">
                                        <Mail className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                                        <Input
                                            id="email"
                                            type="email"
                                            value={user?.email || ''}
                                            className="pl-10"
                                            disabled
                                            readOnly
                                        />
                                    </div>
                                </div>
                                <div className="space-y-2">
                                    <label htmlFor="name" className="text-sm font-medium">Name</label>
                                    <div className="relative">
                                        <User className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                                        <Input
                                            id="name"
                                            type="text"
                                            value={name}
                                            onChange={(e) => setName(e.target.value)}
                                            className="pl-10"
                                            minLength={2}
                                            required
                                        />
                                    </div>
                                </div>
                                <Button type="submit" disabled={savingName}>
                                    {savingName ? (
                                        <>
                                            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                            Saving...
                                        </>
                                    ) : (
                                        'Save name'
                                    )}
                                </Button>
                            </form>
                        </CardContent>
                    </Card>

                    <Card>
                        <CardHeader>
                            <CardTitle>{hasPassword ? 'Change password' : 'Add a password'}</CardTitle>
                            <CardDescription>
                                {hasPassword
                                    ? 'Enter your current password, then choose a new one.'
                                    : 'This Google account has no password yet. Add one to also sign in with email.'}
                            </CardDescription>
                        </CardHeader>
                        <CardContent>
                            <form onSubmit={handlePasswordSubmit} className="space-y-4">
                                {hasPassword && (
                                    <div className="space-y-2">
                                        <label htmlFor="currentPassword" className="text-sm font-medium">Current password</label>
                                        <div className="relative">
                                            <Lock className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                                            <Input
                                                id="currentPassword"
                                                type="password"
                                                value={currentPassword}
                                                onChange={(e) => setCurrentPassword(e.target.value)}
                                                className="pl-10"
                                                required
                                            />
                                        </div>
                                    </div>
                                )}
                                <div className="space-y-2">
                                    <label htmlFor="newPassword" className="text-sm font-medium">New password</label>
                                    <div className="relative">
                                        <Lock className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                                        <Input
                                            id="newPassword"
                                            type="password"
                                            value={newPassword}
                                            onChange={(e) => setNewPassword(e.target.value)}
                                            className="pl-10"
                                            minLength={8}
                                            required
                                        />
                                    </div>
                                </div>
                                <div className="space-y-2">
                                    <label htmlFor="confirmPassword" className="text-sm font-medium">Confirm new password</label>
                                    <div className="relative">
                                        <Lock className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                                        <Input
                                            id="confirmPassword"
                                            type="password"
                                            value={confirmPassword}
                                            onChange={(e) => setConfirmPassword(e.target.value)}
                                            className="pl-10"
                                            minLength={8}
                                            required
                                        />
                                    </div>
                                </div>
                                <Button type="submit" disabled={savingPassword}>
                                    {savingPassword ? (
                                        <>
                                            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                            Saving...
                                        </>
                                    ) : hasPassword ? (
                                        'Update password'
                                    ) : (
                                        'Add password'
                                    )}
                                </Button>
                            </form>
                        </CardContent>
                    </Card>
                </motion.div>
            </div>
        </Layout>
    );
};

export default ProfilePage;
