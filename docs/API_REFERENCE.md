# API Reference

Base URL: `http://localhost:5000/api`

Cookies: authenticated requests use an httpOnly `token` cookie (`credentials: true`). A `Bearer` header is still accepted.

## Authentication (`/auth`)

| Endpoint | Method | Access | Description |
| :--- | :--- | :--- | :--- |
| `/signup` | POST | Public | Registers a new Student or Instructor. Password min 8 characters. |
| `/login` | POST | Public | Authenticates user and sets the session cookie. |
| `/logout` | POST | Public | Clears the session cookie. |
| `/me` | GET | Auth | Current user from the database (source of truth for role). |
| `/google` | POST | Public | Google sign-in. Body: `{ token: Google ID token, role? }`. |
| `/verify-email/:token` | POST | Public | Verifies account (called by the frontend verify page). |
| `/resend-verification` | POST | Public | Resend verification email. |
| `/forgot-password` | POST | Public | Send password reset email. |
| `/reset-password/:token` | POST | Public | Set a new password. |
| `/instructors` | GET | Public | Approved instructors (`_id`, `name` only). |
| `/admin/pending-instructors` | GET | Admin | Instructors awaiting approval. |
| `/admin/approve-instructor/:id` | PUT | Admin | Approves an instructor account. |
| `/admin/reject-instructor/:id` | DELETE | Admin | Rejects and deletes a pending instructor. |

## Projects (`/projects`)

List endpoints accept `page`, `limit` (max 50), and `search`. Admin `/admin/all` also accepts `status`.

| Endpoint | Method | Access | Description |
| :--- | :--- | :--- | :--- |
| `/` | GET | Public | Paginated approved projects. Emails and like user IDs are omitted. |
| `/:id` | GET | Public / Auth | Approved projects are public. Pending/rejected are visible to the owner, assigned instructor, and admins. |
| `/` | POST | Student | Upload a new project. `instructorId` must be a verified, approved instructor. |
| `/:id` | PUT | Student | Edit a pending or rejected project. Rejected items return to pending. |
| `/student/my-projects` | GET | Student | Projects uploaded by the current student. |
| `/instructor/assigned` | GET | Instructor | Approved projects assigned to the current instructor. |
| `/:id/feedback` | PUT | Instructor | Add/update feedback (approved projects only). |
| `/:id/like` | POST | Auth | Toggle like on an approved project. Returns `{ likesCount, hasLiked }`. |
| `/admin/stats` | GET | Admin | Counts: total, pending, approved, rejected. |
| `/admin/all` | GET | Admin | Paginated projects, all statuses. |
| `/admin/pending` | GET | Admin | Paginated pending projects. |
| `/:id/review` | PUT | Admin | Approve or reject a project. |

## Notifications (`/notifications`)

| Endpoint | Method | Access | Description |
| :--- | :--- | :--- | :--- |
| `/` | GET | Auth | List of notifications for current user. |
| `/unread-count` | GET | Auth | Count of unread notifications. |
| `/:id/read` | PUT | Auth | Mark a specific notification as read. |
| `/read-all` | PUT | Auth | Mark all notifications as read. |

## Common Success Response
```json
{
  "success": true,
  "data": { }
}
```

Paginated lists also return `total`, `page`, and `pages`.

## Error Codes
- `400`: Bad Request (Validation failed)
- `401`: Unauthorized (Missing or invalid token)
- `403`: Forbidden (Insufficient role permissions)
- `404`: Not Found
- `429`: Too Many Requests
- `500`: Internal Server Error
