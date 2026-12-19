// src/components/auth/ProtectedRoute.tsx
import React from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';

interface ProtectedRouteProps {
  children: React.ReactNode;
  requiredRole?: string | string[];
  requiredPermission?: string | string[];
  excludeRoles?: string[];
  requireSuperAdmin?: boolean;
}

export const ProtectedRoute: React.FC<ProtectedRouteProps> = ({
  children,
  requiredRole,
  requiredPermission,
  excludeRoles,
  requireSuperAdmin = false,
}) => {
  const { isAuthenticated, isLoading, isSuperAdmin, hasRole, hasPermission } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-2 border-[var(--border-strong)] border-t-[var(--accent)] rounded-full animate-spin" />
          <p className="text-xs font-mono text-[var(--text-3)]">Authenticating…</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (excludeRoles && excludeRoles.some((r) => hasRole(r))) {
    return <Navigate to={isSuperAdmin ? '/admin' : '/'} replace />;
  }

  const missingAdmin = requireSuperAdmin && !isSuperAdmin;
  const roleList = Array.isArray(requiredRole) ? requiredRole : requiredRole ? [requiredRole] : [];
  const missingRole = roleList.length > 0 && !roleList.some((r) => hasRole(r));
  const permList = Array.isArray(requiredPermission) ? requiredPermission : requiredPermission ? [requiredPermission] : [];
  const missingPerm = permList.length > 0 && !permList.some((p) => hasPermission(p));

  if (missingAdmin || missingRole || missingPerm) {
    return (
      <div className="min-h-screen pt-24 pb-12 px-4 flex items-center justify-center">
        <div className="max-w-md w-full p-6 rounded-2xl border border-[var(--threat)]/40 bg-[var(--surface)] text-center space-y-4 font-mono">
          <div className="text-xs uppercase tracking-widest text-[var(--threat)] font-bold">
            403 // Clearance Denied
          </div>
          <h1 className="text-xl font-bold text-[var(--text-1)]">
            Insufficient Role Clearance
          </h1>
          <p className="text-xs text-[var(--text-2)] leading-relaxed">
            Your current role does not have permission to open this console view.
          </p>
          <div className="flex gap-2 justify-center pt-2">
            <Link
              to={isSuperAdmin ? '/admin' : '/scanner'}
              className="px-4 py-2 rounded-lg text-xs border border-[var(--border)] text-[var(--text-1)] hover:bg-[var(--surface-raised)]"
            >
              {isSuperAdmin ? 'Back to Admin Dashboard' : 'Back to Scanner'}
            </Link>
            <Link
              to="/login"
              className="px-4 py-2 rounded-lg text-xs bg-[var(--accent)] text-[#05070A] font-bold"
            >
              Switch Account
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
};

export default ProtectedRoute;
