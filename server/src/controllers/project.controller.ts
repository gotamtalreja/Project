import { Request, Response } from 'express';
import mongoose from 'mongoose';
import Project from '../models/Project';
import User from '../models/User';
import { AuthRequest } from '../middleware/auth.middleware';
import { sendProjectSubmittedEmail, sendProjectApprovalEmail, sendProjectAssignedEmail } from '../services/email.service';
import { createNotification } from './notification.controller';
import { publicErrorMessage } from '../utils/errors';
import { parsePagination, projectSearchFilter } from '../utils/pagination';
import { canViewProject, serializeProject } from '../utils/projectAccess';

const PUBLIC_USER_FIELDS = 'name';
const PRIVATE_USER_FIELDS = 'name email';

const isValidId = (id: string): boolean => mongoose.Types.ObjectId.isValid(id);

const notifyAdminsOfProject = async (studentName: string, projectName: string, projectId: string, isResubmit = false) => {
    const adminEmail = process.env.ADMIN_EMAIL;
    if (adminEmail && !isResubmit) {
        try {
            await sendProjectSubmittedEmail(adminEmail, studentName, projectName);
        } catch (emailError) {
            console.error('Failed to send admin notification email:', emailError);
        }
    }

    try {
        const admins = await User.find({ role: 'admin' });
        for (const admin of admins) {
            await createNotification(
                admin._id.toString(),
                'new_project',
                isResubmit ? 'Project Resubmitted' : 'New Project Submitted',
                `${studentName} ${isResubmit ? 'resubmitted' : 'submitted'} "${projectName}" for review.`,
                projectId
            );
        }
    } catch (notifError) {
        console.error('Failed to create admin notifications:', notifError);
    }
};

export const getAllProjects = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { page, limit, skip, search } = parsePagination(req.query as Record<string, unknown>);
        const filter = projectSearchFilter(search, { status: 'approved' });

        const [projects, total] = await Promise.all([
            Project.find(filter)
                .populate('studentId', PUBLIC_USER_FIELDS)
                .populate('instructorId', PUBLIC_USER_FIELDS)
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit),
            Project.countDocuments(filter),
        ]);

        res.status(200).json({
            success: true,
            count: projects.length,
            total,
            page,
            pages: Math.ceil(total / limit) || 1,
            data: projects.map((project) => serializeProject(project, req.user)),
        });
    } catch (error: unknown) {
        console.error('Get all projects error:', error);
        res.status(500).json({
            success: false,
            message: publicErrorMessage(error, 'Server error fetching projects'),
        });
    }
};

export const getProjectById = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { id } = req.params;
        if (!isValidId(id)) {
            res.status(404).json({ success: false, message: 'Project not found' });
            return;
        }

        const project = await Project.findById(id)
            .populate('studentId', PRIVATE_USER_FIELDS)
            .populate('instructorId', PRIVATE_USER_FIELDS);

        if (!project || !canViewProject(project, req.user)) {
            res.status(404).json({
                success: false,
                message: 'Project not found',
            });
            return;
        }

        res.status(200).json({
            success: true,
            data: serializeProject(project, req.user),
        });
    } catch (error: unknown) {
        console.error('Get project by ID error:', error);
        res.status(500).json({
            success: false,
            message: publicErrorMessage(error, 'Server error fetching project'),
        });
    }
};

export const createProject = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const {
            projectName,
            groupMembers,
            subject,
            technologies,
            youtubeLink,
            descriptionLink,
            instructorId,
        } = req.body;

        const instructor = await User.findOne({
            _id: instructorId,
            role: 'instructor',
            isVerified: true,
            isApproved: true,
        });

        if (!instructor) {
            res.status(400).json({
                success: false,
                message: 'Please assign a valid approved instructor',
            });
            return;
        }

        const project = await Project.create({
            projectName,
            groupMembers,
            subject,
            technologies,
            youtubeLink,
            descriptionLink,
            studentId: req.user!.id,
            instructorId,
            status: 'pending',
        });

        const populatedProject = await Project.findById(project._id)
            .populate('studentId', PRIVATE_USER_FIELDS)
            .populate('instructorId', PUBLIC_USER_FIELDS);

        const student = await User.findById(req.user!.id);
        await notifyAdminsOfProject(student?.name || 'A student', projectName, project._id.toString());

        res.status(201).json({
            success: true,
            message: 'Project submitted successfully! It will be visible after admin approval.',
            data: populatedProject ? serializeProject(populatedProject, req.user) : populatedProject,
        });
    } catch (error: unknown) {
        console.error('Create project error:', error);
        res.status(500).json({
            success: false,
            message: publicErrorMessage(error, 'Server error creating project'),
        });
    }
};

export const updateProject = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { id } = req.params;
        if (!isValidId(id)) {
            res.status(404).json({ success: false, message: 'Project not found' });
            return;
        }

        const project = await Project.findById(id);
        if (!project) {
            res.status(404).json({ success: false, message: 'Project not found' });
            return;
        }

        if (project.studentId.toString() !== req.user!.id) {
            res.status(403).json({
                success: false,
                message: 'You are not authorized to update this project',
            });
            return;
        }

        if (!['pending', 'rejected'].includes(project.status)) {
            res.status(400).json({
                success: false,
                message: 'Only pending or rejected projects can be edited',
            });
            return;
        }

        const {
            projectName,
            groupMembers,
            subject,
            technologies,
            youtubeLink,
            descriptionLink,
            instructorId,
        } = req.body;

        const instructor = await User.findOne({
            _id: instructorId,
            role: 'instructor',
            isVerified: true,
            isApproved: true,
        });

        if (!instructor) {
            res.status(400).json({
                success: false,
                message: 'Please assign a valid approved instructor',
            });
            return;
        }

        const wasRejected = project.status === 'rejected';
        project.projectName = projectName;
        project.groupMembers = groupMembers;
        project.subject = subject;
        project.technologies = technologies;
        project.youtubeLink = youtubeLink;
        project.descriptionLink = descriptionLink;
        project.instructorId = instructorId;
        project.status = 'pending';
        if (wasRejected) {
            project.adminRemarks = '';
        }
        await project.save();

        const populatedProject = await Project.findById(project._id)
            .populate('studentId', PRIVATE_USER_FIELDS)
            .populate('instructorId', PUBLIC_USER_FIELDS);

        if (wasRejected) {
            const student = await User.findById(req.user!.id);
            await notifyAdminsOfProject(student?.name || 'A student', projectName, project._id.toString(), true);
        }

        res.status(200).json({
            success: true,
            message: wasRejected
                ? 'Project resubmitted for admin review.'
                : 'Project updated successfully.',
            data: populatedProject ? serializeProject(populatedProject, req.user) : populatedProject,
        });
    } catch (error: unknown) {
        console.error('Update project error:', error);
        res.status(500).json({
            success: false,
            message: publicErrorMessage(error, 'Server error updating project'),
        });
    }
};

export const getStudentProjects = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const projects = await Project.find({ studentId: req.user!.id })
            .populate('instructorId', PUBLIC_USER_FIELDS)
            .sort({ createdAt: -1 });

        res.status(200).json({
            success: true,
            count: projects.length,
            data: projects.map((project) => serializeProject(project, req.user)),
        });
    } catch (error: unknown) {
        console.error('Get student projects error:', error);
        res.status(500).json({
            success: false,
            message: publicErrorMessage(error, 'Server error fetching student projects'),
        });
    }
};

export const getInstructorProjects = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const projects = await Project.find({ instructorId: req.user!.id, status: 'approved' })
            .populate('studentId', PRIVATE_USER_FIELDS)
            .sort({ createdAt: -1 });

        res.status(200).json({
            success: true,
            count: projects.length,
            data: projects.map((project) => serializeProject(project, req.user)),
        });
    } catch (error: unknown) {
        console.error('Get instructor projects error:', error);
        res.status(500).json({
            success: false,
            message: publicErrorMessage(error, 'Server error fetching instructor projects'),
        });
    }
};

export const addFeedback = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { id } = req.params;
        const { feedback } = req.body;

        if (!isValidId(id)) {
            res.status(404).json({ success: false, message: 'Project not found' });
            return;
        }

        const project = await Project.findById(id);

        if (!project) {
            res.status(404).json({
                success: false,
                message: 'Project not found',
            });
            return;
        }

        if (project.status !== 'approved') {
            res.status(400).json({
                success: false,
                message: 'Feedback can only be added to approved projects',
            });
            return;
        }

        if (project.instructorId.toString() !== req.user!.id) {
            res.status(403).json({
                success: false,
                message: 'You are not authorized to add feedback to this project',
            });
            return;
        }

        project.instructorFeedback = feedback;
        await project.save();

        const updatedProject = await Project.findById(id)
            .populate('studentId', PRIVATE_USER_FIELDS)
            .populate('instructorId', PUBLIC_USER_FIELDS);

        if (updatedProject) {
            const student = updatedProject.studentId as { _id?: unknown; name?: string };
            if (student?._id) {
                try {
                    await createNotification(
                        String(student._id),
                        'project_approved',
                        'Instructor Feedback Updated',
                        `Feedback was added to "${updatedProject.projectName}".`,
                        updatedProject._id.toString()
                    );
                } catch (notifError) {
                    console.error('Failed to create feedback notification:', notifError);
                }
            }
        }

        res.status(200).json({
            success: true,
            message: 'Feedback added successfully',
            data: updatedProject ? serializeProject(updatedProject, req.user) : updatedProject,
        });
    } catch (error: unknown) {
        console.error('Add feedback error:', error);
        res.status(500).json({
            success: false,
            message: publicErrorMessage(error, 'Server error adding feedback'),
        });
    }
};

export const toggleLike = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { id } = req.params;
        const userId = req.user!.id;

        if (!isValidId(id)) {
            res.status(404).json({ success: false, message: 'Project not found' });
            return;
        }

        const addResult = await Project.findOneAndUpdate(
            { _id: id, status: 'approved', likes: { $ne: userId } },
            { $addToSet: { likes: userId } },
            { new: true }
        );

        if (addResult) {
            res.status(200).json({
                success: true,
                message: 'Project liked',
                data: {
                    likesCount: addResult.likes.length,
                    hasLiked: true,
                },
            });
            return;
        }

        const pullResult = await Project.findOneAndUpdate(
            { _id: id, status: 'approved', likes: userId },
            { $pull: { likes: userId } },
            { new: true }
        );

        if (pullResult) {
            res.status(200).json({
                success: true,
                message: 'Project unliked',
                data: {
                    likesCount: pullResult.likes.length,
                    hasLiked: false,
                },
            });
            return;
        }

        res.status(404).json({
            success: false,
            message: 'Project not found',
        });
    } catch (error: unknown) {
        console.error('Toggle like error:', error);
        res.status(500).json({
            success: false,
            message: publicErrorMessage(error, 'Server error toggling like'),
        });
    }
};

export const getAdminStats = async (_req: AuthRequest, res: Response): Promise<void> => {
    try {
        const [total, pending, approved, rejected] = await Promise.all([
            Project.countDocuments(),
            Project.countDocuments({ status: 'pending' }),
            Project.countDocuments({ status: 'approved' }),
            Project.countDocuments({ status: 'rejected' }),
        ]);

        res.status(200).json({
            success: true,
            data: { total, pending, approved, rejected },
        });
    } catch (error: unknown) {
        console.error('Get admin stats error:', error);
        res.status(500).json({
            success: false,
            message: publicErrorMessage(error, 'Server error fetching stats'),
        });
    }
};

export const getAllProjectsAdmin = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { page, limit, skip, search } = parsePagination(req.query as Record<string, unknown>, 20);
        const status = typeof req.query.status === 'string' ? req.query.status : '';
        const extra: Record<string, unknown> = {};
        if (['pending', 'approved', 'rejected'].includes(status)) {
            extra.status = status;
        }
        const filter = projectSearchFilter(search, extra);

        const [projects, total] = await Promise.all([
            Project.find(filter)
                .populate('studentId', PRIVATE_USER_FIELDS)
                .populate('instructorId', PRIVATE_USER_FIELDS)
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit),
            Project.countDocuments(filter),
        ]);

        res.status(200).json({
            success: true,
            count: projects.length,
            total,
            page,
            pages: Math.ceil(total / limit) || 1,
            data: projects.map((project) => serializeProject(project, req.user)),
        });
    } catch (error: unknown) {
        console.error('Get all projects admin error:', error);
        res.status(500).json({
            success: false,
            message: publicErrorMessage(error, 'Server error fetching projects'),
        });
    }
};

export const getPendingProjects = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { page, limit, skip, search } = parsePagination(req.query as Record<string, unknown>, 20);
        const filter = projectSearchFilter(search, { status: 'pending' });

        const [projects, total] = await Promise.all([
            Project.find(filter)
                .populate('studentId', PRIVATE_USER_FIELDS)
                .populate('instructorId', PRIVATE_USER_FIELDS)
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit),
            Project.countDocuments(filter),
        ]);

        res.status(200).json({
            success: true,
            count: projects.length,
            total,
            page,
            pages: Math.ceil(total / limit) || 1,
            data: projects.map((project) => serializeProject(project, req.user)),
        });
    } catch (error: unknown) {
        console.error('Get pending projects error:', error);
        res.status(500).json({
            success: false,
            message: publicErrorMessage(error, 'Server error fetching pending projects'),
        });
    }
};

export const reviewProject = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { id } = req.params;
        const { status, remarks } = req.body;

        if (!isValidId(id)) {
            res.status(404).json({ success: false, message: 'Project not found' });
            return;
        }

        if (!['approved', 'rejected'].includes(status)) {
            res.status(400).json({
                success: false,
                message: 'Status must be either "approved" or "rejected"',
            });
            return;
        }

        const project = await Project.findById(id)
            .populate('studentId', PRIVATE_USER_FIELDS)
            .populate('instructorId', PRIVATE_USER_FIELDS);

        if (!project) {
            res.status(404).json({
                success: false,
                message: 'Project not found',
            });
            return;
        }

        project.status = status;
        project.adminRemarks = remarks || '';
        await project.save();

        const student = project.studentId as any;
        if (student?.email) {
            try {
                await sendProjectApprovalEmail(
                    student.email,
                    student.name,
                    project.projectName,
                    status,
                    remarks
                );
            } catch (emailError) {
                console.error('Failed to send approval email to student:', emailError);
            }
        }

        if (student?._id) {
            try {
                await createNotification(
                    student._id.toString(),
                    status === 'approved' ? 'project_approved' : 'project_rejected',
                    `Project ${status === 'approved' ? 'Approved' : 'Rejected'}`,
                    `Your project "${project.projectName}" has been ${status}.${remarks ? ' Remarks: ' + remarks : ''}`,
                    project._id.toString()
                );
            } catch (notifError) {
                console.error('Failed to create student notification:', notifError);
            }
        }

        if (status === 'approved') {
            const instructor = project.instructorId as any;
            if (instructor?.email) {
                try {
                    await sendProjectAssignedEmail(
                        instructor.email,
                        instructor.name,
                        student?.name || 'Unknown',
                        project.projectName
                    );
                } catch (emailError) {
                    console.error('Failed to send assignment email to instructor:', emailError);
                }
            }
            if (instructor?._id) {
                try {
                    await createNotification(
                        instructor._id.toString(),
                        'project_assigned',
                        'New Project Assigned',
                        `"${project.projectName}" by ${student?.name || 'a student'} has been assigned to you.`,
                        project._id.toString()
                    );
                } catch (notifError) {
                    console.error('Failed to create instructor notification:', notifError);
                }
            }
        }

        res.status(200).json({
            success: true,
            message: `Project ${status} successfully`,
            data: serializeProject(project, req.user),
        });
    } catch (error: unknown) {
        console.error('Review project error:', error);
        res.status(500).json({
            success: false,
            message: publicErrorMessage(error, 'Server error reviewing project'),
        });
    }
};
