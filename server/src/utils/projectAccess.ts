export type Viewer = {
    id: string;
    role: string;
} | undefined;

const idOf = (ref: unknown): string => {
    if (!ref) {
        return '';
    }
    if (typeof ref === 'string') {
        return ref;
    }
    if (typeof ref === 'object' && ref !== null) {
        const obj = ref as { _id?: unknown };
        if (obj._id) {
            return String(obj._id);
        }
    }
    return String(ref);
};

export const canViewProject = (
    project: { status: string; studentId: unknown; instructorId: unknown },
    viewer: Viewer
): boolean => {
    if (project.status === 'approved') {
        return true;
    }
    if (!viewer) {
        return false;
    }
    if (viewer.role === 'admin') {
        return true;
    }
    return viewer.id === idOf(project.studentId) || viewer.id === idOf(project.instructorId);
};

export const canSeePrivateProjectFields = (
    project: { studentId: unknown; instructorId: unknown },
    viewer: Viewer
): boolean => {
    if (!viewer) {
        return false;
    }
    if (viewer.role === 'admin') {
        return true;
    }
    return viewer.id === idOf(project.studentId) || viewer.id === idOf(project.instructorId);
};

export const serializeProject = (project: any, viewer?: Viewer) => {
    const obj = typeof project.toObject === 'function' ? project.toObject() : { ...project };
    const includePrivate = canSeePrivateProjectFields(obj, viewer);
    const likes = (obj.likes || []).map((id: unknown) => String(id));

    obj.likesCount = likes.length;
    obj.hasLiked = viewer ? likes.includes(viewer.id) : false;
    delete obj.likes;

    if (obj.studentId && typeof obj.studentId === 'object') {
        obj.studentId = { ...obj.studentId };
        if (!includePrivate) {
            delete obj.studentId.email;
        }
    }
    if (obj.instructorId && typeof obj.instructorId === 'object') {
        obj.instructorId = { ...obj.instructorId };
        if (!includePrivate) {
            delete obj.instructorId.email;
        }
    }

    if (!includePrivate) {
        delete obj.adminRemarks;
    }

    return obj;
};
