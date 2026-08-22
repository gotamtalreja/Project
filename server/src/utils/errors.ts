export function publicErrorMessage(error: unknown, fallback: string): string {
    if (process.env.NODE_ENV === 'development' && error instanceof Error && error.message) {
        return error.message;
    }
    return fallback;
}
