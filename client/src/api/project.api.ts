import api from './api';

export interface Project {
    _id: string;
    projectName: string;
    groupMembers: string[];
    subject: string;
    technologies: string[];
    youtubeLink: string;
    descriptionLink: string;
    studentId: {
        _id: string;
        name: string;
        email?: string;
    } | null;
    instructorId: {
        _id: string;
        name: string;
        email?: string;
    } | null;
    instructorFeedback?: string;
    likesCount: number;
    hasLiked: boolean;
    status: 'pending' | 'approved' | 'rejected';
    adminRemarks?: string;
    createdAt: string;
    updatedAt: string;
}

export interface CreateProjectData {
    projectName: string;
    groupMembers: string[];
    subject: string;
    technologies: string[];
    youtubeLink: string;
    descriptionLink: string;
    instructorId: string;
}

export interface PaginatedProjects {
    data: Project[];
    total: number;
    page: number;
    pages: number;
}

export const projectAPI = {
    getAllProjects: async (params?: { page?: number; limit?: number; search?: string }): Promise<PaginatedProjects> => {
        const response = await api.get('/projects', { params });
        return {
            data: response.data.data,
            total: response.data.total ?? response.data.count ?? 0,
            page: response.data.page ?? 1,
            pages: response.data.pages ?? 1,
        };
    },

    getProjectById: async (id: string): Promise<Project> => {
        const response = await api.get(`/projects/${id}`);
        return response.data.data;
    },

    createProject: async (data: CreateProjectData): Promise<Project> => {
        const response = await api.post('/projects', data);
        return response.data.data;
    },

    updateProject: async (id: string, data: CreateProjectData): Promise<Project> => {
        const response = await api.put(`/projects/${id}`, data);
        return response.data.data;
    },

    getStudentProjects: async (): Promise<Project[]> => {
        const response = await api.get('/projects/student/my-projects');
        return response.data.data;
    },

    getInstructorProjects: async (): Promise<Project[]> => {
        const response = await api.get('/projects/instructor/assigned');
        return response.data.data;
    },

    addFeedback: async (id: string, feedback: string): Promise<Project> => {
        const response = await api.put(`/projects/${id}/feedback`, { feedback });
        return response.data.data;
    },

    toggleLike: async (id: string): Promise<{ likesCount: number; hasLiked: boolean }> => {
        const response = await api.post(`/projects/${id}/like`);
        return response.data.data;
    },

    getAdminStats: async (): Promise<{ total: number; pending: number; approved: number; rejected: number }> => {
        const response = await api.get('/projects/admin/stats');
        return response.data.data;
    },

    getAllProjectsAdmin: async (params?: { page?: number; limit?: number; search?: string; status?: string }): Promise<PaginatedProjects> => {
        const response = await api.get('/projects/admin/all', { params });
        return {
            data: response.data.data,
            total: response.data.total ?? response.data.count ?? 0,
            page: response.data.page ?? 1,
            pages: response.data.pages ?? 1,
        };
    },

    getPendingProjects: async (params?: { page?: number; limit?: number; search?: string }): Promise<PaginatedProjects> => {
        const response = await api.get('/projects/admin/pending', { params });
        return {
            data: response.data.data,
            total: response.data.total ?? response.data.count ?? 0,
            page: response.data.page ?? 1,
            pages: response.data.pages ?? 1,
        };
    },

    reviewProject: async (id: string, status: 'approved' | 'rejected', remarks?: string): Promise<Project> => {
        const response = await api.put(`/projects/${id}/review`, { status, remarks });
        return response.data.data;
    },
};
