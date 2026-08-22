import assert from 'assert';
import {
    canSeePrivateProjectFields,
    canViewProject,
    serializeProject,
} from './projectAccess';

const project = {
    status: 'pending',
    studentId: { _id: 'student1', name: 'Ali', email: 'ali@iba-suk.edu.pk' },
    instructorId: { _id: 'instr1', name: 'Sara', email: 'sara@iba-suk.edu.pk' },
    likes: ['student1', 'other'],
    adminRemarks: 'Needs a better demo',
    projectName: 'Demo',
};

assert.strictEqual(canViewProject(project, undefined), false, 'public cannot see pending');
assert.strictEqual(canViewProject({ ...project, status: 'approved' }, undefined), true, 'public can see approved');
assert.strictEqual(canViewProject(project, { id: 'student1', role: 'student' }), true, 'owner can see pending');
assert.strictEqual(canViewProject(project, { id: 'instr1', role: 'instructor' }), true, 'assigned instructor can see pending');
assert.strictEqual(canViewProject(project, { id: 'admin1', role: 'admin' }), true, 'admin can see pending');
assert.strictEqual(canViewProject(project, { id: 'stranger', role: 'student' }), false, 'other student cannot see pending');

assert.strictEqual(canSeePrivateProjectFields(project, undefined), false);
assert.strictEqual(canSeePrivateProjectFields(project, { id: 'student1', role: 'student' }), true);

const publicView = serializeProject({ ...project, status: 'approved' }, undefined);
assert.strictEqual(publicView.likesCount, 2);
assert.strictEqual(publicView.hasLiked, false);
assert.strictEqual(publicView.likes, undefined);
assert.strictEqual(publicView.studentId.email, undefined);
assert.strictEqual(publicView.adminRemarks, undefined);

const ownerView = serializeProject(project, { id: 'student1', role: 'student' });
assert.strictEqual(ownerView.hasLiked, true);
assert.strictEqual(ownerView.studentId.email, 'ali@iba-suk.edu.pk');
assert.strictEqual(ownerView.adminRemarks, 'Needs a better demo');

console.log('projectAccess tests passed');
