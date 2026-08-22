export interface Pagination {
    page: number;
    limit: number;
    skip: number;
    search: string;
}

const escapeRegex = (value: string): string =>
    value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const parsePagination = (
    query: Record<string, unknown>,
    defaultLimit = 12
): Pagination => {
    const page = Math.max(1, parseInt(String(query.page ?? '1'), 10) || 1);
    const limit = Math.min(
        50,
        Math.max(1, parseInt(String(query.limit ?? String(defaultLimit)), 10) || defaultLimit)
    );
    const search = typeof query.search === 'string' ? query.search.trim().slice(0, 100) : '';
    return { page, limit, skip: (page - 1) * limit, search };
};

export const projectSearchFilter = (
    search: string,
    extra: Record<string, unknown> = {}
): Record<string, unknown> => {
    if (!search) {
        return extra;
    }

    const pattern = escapeRegex(search);
    return {
        ...extra,
        $or: [
            { projectName: { $regex: pattern, $options: 'i' } },
            { subject: { $regex: pattern, $options: 'i' } },
            { technologies: { $elemMatch: { $regex: pattern, $options: 'i' } } },
        ],
    };
};
