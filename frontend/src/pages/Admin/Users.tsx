// src/pages/Admin/Users.tsx
import React, { useEffect, useState, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { userApi } from '../../lib/api/user.api';
import { roleApi } from '../../lib/api/role.api';
import { User, Role, UserStatus } from '../../types';
import { Button, Card, Badge } from '../../components/ui';

const ROLE_OPTIONS: Array<{ slug: string; label: string }> = [
  { slug: 'super_admin', label: 'Admin' },
  { slug: 'supervisor', label: 'Supervisor' },
  { slug: 'screening_officer', label: 'Officer' },
  { slug: 'auditor', label: 'Auditor' },
];

export const UsersManagementPanel: React.FC<{ embedded?: boolean }> = ({ embedded = false }) => {
  const [users, setUsers] = useState<User[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create User Modal
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [newUser, setNewUser] = useState({
    name: '',
    email: '',
    password: '',
    role: 'screening_officer',
  });

  // Invite User Modal
  const [isInviteModalOpen, setIsInviteModalOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('screening_officer');
  const [inviteLink, setInviteLink] = useState<string | null>(null);

  const [actionLoading, setActionLoading] = useState(false);

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await userApi.listUsers({
        page,
        limit: 10,
        search: search.trim() || undefined,
        role: roleFilter || undefined,
        status: statusFilter || undefined,
      });
      if (res.success) {
        setUsers(res.data);
        setTotalPages(res.pagination.totalPages || 1);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load user accounts.');
    } finally {
      setLoading(false);
    }
  }, [page, search, roleFilter, statusFilter]);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  useEffect(() => {
    roleApi.listRoles().then((res) => {
      if (res.success && res.data?.roles) {
        setRoles(res.data.roles);
      }
    }).catch(() => {});
  }, []);

  const roleChoices = roles.length > 0
    ? roles.map((r) => ({ slug: r.slug, label: r.name }))
    : ROLE_OPTIONS;

  const handleStatusChange = async (userId: string, newStatus: UserStatus) => {
    setError(null);
    setNotice(null);
    try {
      await userApi.updateUser(userId, { status: newStatus });
      setNotice(
        ['INACTIVE', 'SUSPENDED'].includes(newStatus)
          ? 'User disabled and active refresh tokens revoked.'
          : 'User status updated.'
      );
      await fetchUsers();
    } catch (err: any) {
      setError(err.message || 'Failed to update user status');
    }
  };

  const handleRoleChange = async (userId: string, newRoleSlug: string) => {
    setError(null);
    setNotice(null);
    try {
      await userApi.updateUser(userId, { roles: [newRoleSlug] });
      setNotice('User role updated and audited.');
      await fetchUsers();
    } catch (err: any) {
      setError(err.message || 'Failed to update user role');
    }
  };

  const handleRevokeSessions = async (userId: string, email: string) => {
    setError(null);
    setNotice(null);
    try {
      await userApi.revokeSessions(userId);
      setNotice(`Force sign-out completed: refresh tokens revoked for ${email}.`);
    } catch (err: any) {
      setError(err.message || 'Failed to revoke sessions');
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionLoading(true);
    setError(null);
    try {
      await userApi.createUser({
        name: newUser.name,
        email: newUser.email,
        password: newUser.password,
        roles: [newUser.role],
        status: 'ACTIVE',
        emailVerified: true,
      });
      setIsCreateModalOpen(false);
      setNewUser({ name: '', email: '', password: '', role: 'screening_officer' });
      setNotice(`Created user ${newUser.email}.`);
      await fetchUsers();
    } catch (err: any) {
      setError(err.message || 'Failed to create user');
    } finally {
      setActionLoading(false);
    }
  };

  const handleInviteUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionLoading(true);
    setError(null);
    try {
      const res = await userApi.inviteUser({ email: inviteEmail, role: inviteRole });
      setInviteLink(res.data.invitationLink);
      setInviteEmail('');
      setNotice('Invitation generated and logged.');
    } catch (err: any) {
      setError(err.message || 'Failed to send invitation');
    } finally {
      setActionLoading(false);
    }
  };

  return (
    <div className={embedded ? 'space-y-4' : 'min-h-screen pt-24 pb-16 px-4 sm:px-6 max-w-7xl mx-auto space-y-6'}>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          {!embedded && (
            <p className="text-xs font-semibold uppercase tracking-widest text-[var(--accent)] mb-1 font-mono">
              System Administration
            </p>
          )}
          <h2 className="text-lg sm:text-xl font-semibold text-[var(--text-1)] font-mono">
            Users & Role Management
          </h2>
          <p className="text-xs text-[var(--text-3)] font-mono">
            Invite operators, assign roles (Admin, Supervisor, Officer, Auditor), and manage account status.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setInviteLink(null);
              setIsInviteModalOpen(true);
            }}
          >
            Invite by Email
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => setIsCreateModalOpen(true)}
          >
            + Add User
          </Button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-[var(--threat)]/10 border border-[var(--threat)]/40 text-xs font-mono text-[var(--threat)] flex justify-between items-center">
          <span>{error}</span>
          <button onClick={() => setError(null)} className="underline ml-3">Dismiss</button>
        </div>
      )}
      {notice && (
        <div className="p-3 rounded-xl bg-[var(--safe)]/10 border border-[var(--safe)]/40 text-xs font-mono text-[var(--safe)] flex justify-between items-center">
          <span>{notice}</span>
          <button onClick={() => setNotice(null)} className="underline ml-3">Dismiss</button>
        </div>
      )}

      {/* Search & Filters */}
      <Card className="p-4">
        <div className="grid sm:grid-cols-12 gap-3 text-xs font-mono">
          <div className="sm:col-span-6">
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search users by name or email..."
              className="w-full px-3 py-2 rounded bg-[var(--surface-raised)] border border-[var(--border)] text-[var(--text-1)] placeholder-[var(--text-3)] focus:outline-none focus:border-[var(--accent)]"
            />
          </div>
          <div className="sm:col-span-3">
            <select
              aria-label="Filter by role"
              value={roleFilter}
              onChange={(e) => {
                setRoleFilter(e.target.value);
                setPage(1);
              }}
              className="w-full px-3 py-2 rounded bg-[var(--surface-raised)] border border-[var(--border)] text-[var(--text-1)] focus:outline-none focus:border-[var(--accent)]"
            >
              <option value="">All Roles</option>
              {roleChoices.map((r) => (
                <option key={r.slug} value={r.slug}>{r.label}</option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-3">
            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              className="w-full px-3 py-2 rounded bg-[var(--surface-raised)] border border-[var(--border)] text-[var(--text-1)] focus:outline-none focus:border-[var(--accent)]"
            >
              <option value="">All Statuses</option>
              <option value="ACTIVE">ACTIVE</option>
              <option value="INACTIVE">INACTIVE</option>
              <option value="SUSPENDED">SUSPENDED</option>
              <option value="PENDING_VERIFICATION">PENDING_VERIFICATION</option>
            </select>
          </div>
        </div>
      </Card>

      {/* Table */}
      <Card className="overflow-hidden">
        {loading ? (
          <div className="p-10 text-center">
            <div className="w-7 h-7 mx-auto border-2 border-[var(--border-strong)] border-t-[var(--accent)] rounded-full animate-spin mb-2" />
            <p className="text-xs font-mono text-[var(--text-3)]">Loading users…</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-mono">
              <thead className="bg-[var(--surface-raised)] border-b border-[var(--border)] text-[var(--text-2)] uppercase">
                <tr>
                  <th className="px-4 py-3">User</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Created</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)] text-[var(--text-1)]">
                {users.map((u) => {
                  const primaryRole = u.roles?.[0] || 'screening_officer';
                  const isDisabled = ['INACTIVE', 'SUSPENDED'].includes(u.status);
                  return (
                    <tr key={u.id} className="hover:bg-[var(--surface-raised)]/40 transition-colors">
                      <td className="px-4 py-3">
                        <div className="font-bold text-sm text-[var(--text-1)]">{u.name}</div>
                        <div className="text-[11px] text-[var(--text-3)]">{u.email}</div>
                      </td>
                      <td className="px-4 py-3">
                        <select
                          aria-label={`Role for ${u.email}`}
                          value={primaryRole}
                          onChange={(e) => handleRoleChange(u.id, e.target.value)}
                          className="bg-[var(--surface-raised)] border border-[var(--border)] rounded px-2 py-1 text-xs focus:outline-none focus:border-[var(--accent)]"
                        >
                          {roleChoices.map((r) => (
                            <option key={r.slug} value={r.slug}>{r.label}</option>
                          ))}
                        </select>
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant={u.status === 'ACTIVE' ? 'safe' : 'threat'} size="sm" dot>
                          {u.status}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-[var(--text-3)]">
                        {new Date(u.createdAt).toLocaleDateString()}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex items-center justify-end gap-2">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleStatusChange(u.id, isDisabled ? 'ACTIVE' : 'SUSPENDED')}
                          >
                            {isDisabled ? 'Enable' : 'Disable'}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => handleRevokeSessions(u.id, u.email)}
                          >
                            Force Sign-Out
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {users.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-[var(--text-3)]">
                      No matching users found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {totalPages > 1 && (
          <div className="p-4 border-t border-[var(--border)] flex items-center justify-between text-xs font-mono">
            <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
              Previous
            </Button>
            <span className="text-[var(--text-2)]">Page {page} of {totalPages}</span>
            <Button size="sm" variant="secondary" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
              Next
            </Button>
          </div>
        )}
      </Card>

      {/* Invite User Modal */}
      <AnimatePresence>
        {isInviteModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="w-full max-w-md"
            >
              <Card className="p-6 bg-[var(--surface)] border-[var(--border-strong)] shadow-2xl space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-bold text-[var(--text-1)] font-mono">Invite User by Email</h3>
                  <button onClick={() => setIsInviteModalOpen(false)} className="text-[var(--text-3)] hover:text-[var(--text-1)]">✕</button>
                </div>

                {inviteLink ? (
                  <div className="space-y-3 text-xs font-mono">
                    <div className="p-3 rounded-lg bg-[var(--safe)]/10 border border-[var(--safe)]/40 text-[var(--safe)]">
                      Invite created (email service stub logged to console). Share this demo invite link:
                    </div>
                    <div className="p-3 rounded-lg bg-[var(--surface-raised)] border border-[var(--border)] break-all select-all text-[var(--accent)]">
                      {inviteLink}
                    </div>
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        className="w-1/2"
                        onClick={() => {
                          navigator.clipboard?.writeText(inviteLink);
                          setNotice('Invite link copied to clipboard.');
                        }}
                      >
                        Copy Link
                      </Button>
                      <Button
                        size="sm"
                        variant="primary"
                        className="w-1/2"
                        onClick={() => {
                          setIsInviteModalOpen(false);
                          setInviteLink(null);
                        }}
                      >
                        Done
                      </Button>
                    </div>
                  </div>
                ) : (
                  <form onSubmit={handleInviteUser} className="space-y-3 text-xs font-mono">
                    <div>
                      <label className="block text-[var(--text-2)] mb-1 uppercase">Email</label>
                      <input
                        type="email"
                        required
                        value={inviteEmail}
                        onChange={(e) => setInviteEmail(e.target.value)}
                        placeholder="new.officer@docshield.ai"
                        className="w-full px-3 py-2 rounded text-sm bg-[var(--surface-raised)] border border-[var(--border)] text-[var(--text-1)] focus:outline-none focus:border-[var(--accent)]"
                      />
                    </div>
                    <div>
                      <label className="block text-[var(--text-2)] mb-1 uppercase">Role</label>
                      <select
                        value={inviteRole}
                        onChange={(e) => setInviteRole(e.target.value)}
                        className="w-full px-3 py-2 rounded text-sm bg-[var(--surface-raised)] border border-[var(--border)] text-[var(--text-1)] focus:outline-none focus:border-[var(--accent)]"
                      >
                        {roleChoices.map((r) => (
                          <option key={r.slug} value={r.slug}>{r.label}</option>
                        ))}
                      </select>
                    </div>
                    <div className="flex gap-2 pt-2">
                      <Button type="button" variant="ghost" size="sm" className="w-1/2" onClick={() => setIsInviteModalOpen(false)}>
                        Cancel
                      </Button>
                      <Button type="submit" variant="primary" size="sm" loading={actionLoading} className="w-1/2">
                        Send Invite
                      </Button>
                    </div>
                  </form>
                )}
              </Card>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Create User Modal */}
      <AnimatePresence>
        {isCreateModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="w-full max-w-md"
            >
              <Card className="p-6 bg-[var(--surface)] border-[var(--border-strong)] shadow-2xl">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-base font-bold text-[var(--text-1)] font-mono">Create New User</h3>
                  <button onClick={() => setIsCreateModalOpen(false)} className="text-[var(--text-3)] hover:text-[var(--text-1)]">✕</button>
                </div>

                <form onSubmit={handleCreateUser} className="space-y-3 text-xs font-mono">
                  <div>
                    <label className="block text-[var(--text-2)] mb-1 uppercase">Name</label>
                    <input
                      type="text"
                      required
                      value={newUser.name}
                      onChange={(e) => setNewUser({ ...newUser, name: e.target.value })}
                      placeholder="Agent John"
                      className="w-full px-3 py-2 rounded text-sm bg-[var(--surface-raised)] border border-[var(--border)] text-[var(--text-1)] focus:outline-none focus:border-[var(--accent)]"
                    />
                  </div>
                  <div>
                    <label className="block text-[var(--text-2)] mb-1 uppercase">Email</label>
                    <input
                      type="email"
                      required
                      value={newUser.email}
                      onChange={(e) => setNewUser({ ...newUser, email: e.target.value })}
                      placeholder="john@docshield.ai"
                      className="w-full px-3 py-2 rounded text-sm bg-[var(--surface-raised)] border border-[var(--border)] text-[var(--text-1)] focus:outline-none focus:border-[var(--accent)]"
                    />
                  </div>
                  <div>
                    <label className="block text-[var(--text-2)] mb-1 uppercase">Initial Password</label>
                    <input
                      type="password"
                      required
                      value={newUser.password}
                      onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
                      placeholder="Min 8 chars"
                      className="w-full px-3 py-2 rounded text-sm bg-[var(--surface-raised)] border border-[var(--border)] text-[var(--text-1)] focus:outline-none focus:border-[var(--accent)]"
                    />
                  </div>
                  <div>
                    <label className="block text-[var(--text-2)] mb-1 uppercase">Assigned Role</label>
                    <select
                      value={newUser.role}
                      onChange={(e) => setNewUser({ ...newUser, role: e.target.value })}
                      className="w-full px-3 py-2 rounded text-sm bg-[var(--surface-raised)] border border-[var(--border)] text-[var(--text-1)] focus:outline-none focus:border-[var(--accent)]"
                    >
                      {roleChoices.map((r) => (
                        <option key={r.slug} value={r.slug}>{r.label}</option>
                      ))}
                    </select>
                  </div>
                  <div className="flex gap-2 pt-3">
                    <Button type="button" variant="ghost" size="sm" onClick={() => setIsCreateModalOpen(false)} className="w-1/2">
                      Cancel
                    </Button>
                    <Button type="submit" variant="primary" size="sm" loading={actionLoading} className="w-1/2">
                      Create User
                    </Button>
                  </div>
                </form>
              </Card>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};

export const AdminUsersPage: React.FC = () => <UsersManagementPanel />;

export default AdminUsersPage;
