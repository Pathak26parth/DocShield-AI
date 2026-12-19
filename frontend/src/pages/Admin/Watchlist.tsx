// src/pages/Admin/Watchlist.tsx
import React, { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Badge, Card, Button, SectionHeader, Input } from '../../components/ui';
import {
  watchlistApi,
  CreateWatchlistParams,
  WatchlistCsvImportReport,
} from '../../lib/api/watchlist.api';
import { useAuth } from '../../hooks/useAuth';
import { WatchlistEntry, RiskLevel } from '../../types';
import { formatDate } from '../../lib/date';

const RISK_BADGES: Record<RiskLevel, 'threat' | 'warning' | 'info' | 'safe'> = {
  CRITICAL: 'threat',
  HIGH: 'threat',
  MEDIUM: 'warning',
  LOW: 'info',
};

const EMPTY_FORM: CreateWatchlistParams = {
  documentNumber: '',
  fullName: '',
  dateOfBirth: '',
  nationality: '',
  reason: 'STOLEN_PASSPORT_ALERT',
  riskLevel: 'CRITICAL',
  listedBy: 'local watchlist',
  expiresAt: '',
};

export const WatchlistManagementPanel: React.FC<{ embedded?: boolean }> = ({ embedded = false }) => {
  const { hasPermission } = useAuth();
  const canCreate = hasPermission('watchlist:create');
  const canUpdate = hasPermission('watchlist:update');
  const canDelete = hasPermission('watchlist:delete');
  const canImport = hasPermission('watchlist:import');

  const [entries, setEntries] = useState<WatchlistEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [includeInactive, setIncludeInactive] = useState(false);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<WatchlistEntry | null>(null);
  const [formData, setFormData] = useState<CreateWatchlistParams>(EMPTY_FORM);

  const [isCsvModalOpen, setIsCsvModalOpen] = useState(false);
  const [csvText, setCsvText] = useState(
    'documentNumber,fullName,dateOfBirth,nationality,reason,riskLevel,expiresAt\nP55443322,Sample Subject,1990-05-14,GBR,STOLEN_PASSPORT_ALERT,HIGH,2028-12-31'
  );
  const [importReport, setImportReport] = useState<WatchlistCsvImportReport | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const fetchWatchlists = useCallback(async () => {
    try {
      setLoading(true);
      const res = await watchlistApi.listWatchlists({
        search: search.trim() || undefined,
        includeInactive,
      });
      setEntries(res.data);
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to load local watchlist');
    } finally {
      setLoading(false);
    }
  }, [search, includeInactive]);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchWatchlists();
    }, 250);
    return () => clearTimeout(timer);
  }, [fetchWatchlists]);

  const openCreateModal = () => {
    setEditingEntry(null);
    setFormData(EMPTY_FORM);
    setErrorMsg(null);
    setIsModalOpen(true);
  };

  const openEditModal = (entry: WatchlistEntry) => {
    setEditingEntry(entry);
    setFormData({
      documentNumber: entry.document_number,
      fullName: entry.full_name || '',
      dateOfBirth: entry.date_of_birth ? String(entry.date_of_birth).slice(0, 10) : '',
      nationality: entry.nationality || '',
      reason: entry.reason,
      riskLevel: entry.risk_level,
      listedBy: entry.listed_by || 'local watchlist',
      expiresAt: entry.expires_at ? new Date(entry.expires_at).toISOString().slice(0, 10) : '',
    });
    setErrorMsg(null);
    setIsModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.documentNumber || !formData.reason) return;
    try {
      setSubmitting(true);
      setErrorMsg(null);
      const payload = {
        ...formData,
        dateOfBirth: formData.dateOfBirth ? formData.dateOfBirth : null,
        expiresAt: formData.expiresAt ? formData.expiresAt : null,
      };
      if (editingEntry) {
        await watchlistApi.updateWatchlistEntry(editingEntry.id, payload);
        setNotice(`Updated local watchlist entry ${formData.documentNumber}.`);
      } else {
        await watchlistApi.createWatchlistEntry(payload);
        setNotice(`Added ${formData.documentNumber} to local watchlist.`);
      }
      setIsModalOpen(false);
      await fetchWatchlists();
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to save watchlist entry');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Deactivate this local watchlist entry?')) return;
    try {
      await watchlistApi.deleteWatchlistEntry(id);
      setNotice('Watchlist entry deactivated.');
      await fetchWatchlists();
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to deactivate entry');
    }
  };

  const handleCsvImport = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      setErrorMsg(null);
      const report = await watchlistApi.importCsv(csvText);
      setImportReport(report);
      setNotice(`CSV import finished: ${report.importedCount} imported, ${report.skippedCount} errors.`);
      await fetchWatchlists();
    } catch (err: any) {
      setErrorMsg(err.message || 'CSV import failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCsvFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setCsvText(String(reader.result || ''));
    reader.readAsText(file);
  };

  return (
    <div className={embedded ? 'space-y-5' : 'min-h-screen pt-14 bg-transparent'}>
      <div className={embedded ? 'space-y-5' : 'max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-6'}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          {embedded ? (
            <div>
              <h3 className="text-base font-bold font-mono text-[var(--text-1)]">Local Watchlist Management</h3>
              <p className="text-xs text-[var(--text-3)] font-mono">
                Matches by document number or full name + date of birth. Source: local watchlist (external registry is a mock stub).
              </p>
            </div>
          ) : (
            <SectionHeader
              eyebrow="Border Screening Operations"
              title="Local Watchlist Database"
              description="Add, edit, deactivate, or CSV-import entries. Matches by document number as well as name and date of birth."
              className="mb-0"
            />
          )}

          <div className="flex flex-wrap items-center gap-2">
            {canImport && (
              <Button variant="outline" size="sm" onClick={() => { setImportReport(null); setIsCsvModalOpen(true); }}>
                Import CSV
              </Button>
            )}
            {canCreate && (
              <Button variant="primary" size="sm" onClick={openCreateModal}>
                + Add Watchlist Entry
              </Button>
            )}
          </div>
        </div>

        {errorMsg && (
          <div className="p-3 rounded-xl bg-[var(--threat)]/10 border border-[var(--threat)]/30 text-xs font-mono text-[var(--threat)] flex justify-between">
            <span>{errorMsg}</span>
            <button onClick={() => setErrorMsg(null)} className="underline ml-3">Dismiss</button>
          </div>
        )}
        {notice && (
          <div className="p-3 rounded-xl bg-[var(--safe)]/10 border border-[var(--safe)]/30 text-xs font-mono text-[var(--safe)] flex justify-between">
            <span>{notice}</span>
            <button onClick={() => setNotice(null)} className="underline ml-3">Dismiss</button>
          </div>
        )}

        {/* Search & Source Info */}
        <div className="grid sm:grid-cols-4 gap-4">
          <Card className="p-4 sm:col-span-2 flex items-center gap-3">
            <Input
              placeholder="Search by Document #, Name, or Reason..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full bg-[var(--surface-raised)]"
            />
            <label className="flex items-center gap-1.5 text-[11px] font-mono text-[var(--text-2)] whitespace-nowrap cursor-pointer">
              <input
                type="checkbox"
                checked={includeInactive}
                onChange={(e) => setIncludeInactive(e.target.checked)}
              />
              Show inactive
            </label>
          </Card>

          <Card className="p-4 flex items-center justify-between">
            <div>
              <span className="text-[10px] font-mono text-[var(--text-3)] uppercase block">Entries Shown</span>
              <span className="text-2xl font-bold font-mono text-[var(--text-1)]">{entries.length}</span>
            </div>
            <Badge variant="neutral" size="sm">local watchlist</Badge>
          </Card>

          <Card className="p-4 flex items-center justify-between">
            <div>
              <span className="text-[10px] font-mono text-[var(--text-3)] uppercase block">External Registry</span>
              <span className="text-xs font-bold font-mono text-[var(--text-2)]">Mock Interface (Local Only)</span>
            </div>
            <Badge variant="warning" size="sm">Roadmap</Badge>
          </Card>
        </div>

        {/* Watchlist Table */}
        <Card className="overflow-hidden border-[var(--border)]">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[var(--surface-raised)] border-b border-[var(--border)] text-[10px] font-mono uppercase text-[var(--text-3)]">
                <tr>
                  <th className="px-4 py-3">Document #</th>
                  <th className="px-4 py-3">Full Name & DOB</th>
                  <th className="px-4 py-3">Reason</th>
                  <th className="px-4 py-3">Risk</th>
                  <th className="px-4 py-3">Source</th>
                  <th className="px-4 py-3">Expires</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)] font-mono">
                {loading ? (
                  <tr><td colSpan={8} className="p-8 text-center text-[var(--text-3)]">Loading local watchlist…</td></tr>
                ) : entries.length === 0 ? (
                  <tr><td colSpan={8} className="p-8 text-center text-[var(--text-3)]">No matching watchlist entries found.</td></tr>
                ) : (
                  entries.map((item) => {
                    const isExpired = Boolean(item.expires_at && new Date(item.expires_at) <= new Date());
                    return (
                      <tr key={item.id} className="hover:bg-[var(--surface-alt)]/50 transition-colors">
                        <td className="px-4 py-3 font-bold text-[var(--text-1)]">{item.document_number}</td>
                        <td className="px-4 py-3 text-[var(--text-1)]">
                          <div>{item.full_name || '—'}</div>
                          {item.date_of_birth && (
                            <span className="text-[10px] text-[var(--text-3)]">DOB: {String(item.date_of_birth).slice(0, 10)}</span>
                          )}
                        </td>
                        <td className="px-4 py-3">{item.reason.replace(/_/g, ' ')}</td>
                        <td className="px-4 py-3">
                          <Badge variant={RISK_BADGES[item.risk_level] || 'threat'} size="sm">{item.risk_level}</Badge>
                        </td>
                        <td className="px-4 py-3 text-[var(--text-2)]">{item.source || 'local watchlist'}</td>
                        <td className="px-4 py-3 text-[var(--text-2)]">
                          {item.expires_at ? formatDate(item.expires_at) : 'No expiry'}
                        </td>
                        <td className="px-4 py-3">
                          <Badge variant={!item.is_active || isExpired ? 'neutral' : 'safe'} size="sm">
                            {!item.is_active ? 'INACTIVE' : isExpired ? 'EXPIRED' : 'ACTIVE'}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-right space-x-2">
                          {canUpdate && (
                            <Button variant="outline" size="sm" onClick={() => openEditModal(item)}>
                              Edit
                            </Button>
                          )}
                          {canDelete && item.is_active && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="text-[var(--threat)]"
                              onClick={() => handleDelete(item.id)}
                            >
                              Deactivate
                            </Button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </Card>

        {/* Add / Edit Modal */}
        <AnimatePresence>
          {isModalOpen && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
              <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }} className="w-full max-w-lg">
                <Card className="p-6 border-[var(--border-accent)] shadow-2xl">
                  <div className="flex items-center justify-between pb-4 mb-4 border-b border-[var(--border)]">
                    <h3 className="text-sm font-bold text-[var(--text-1)] uppercase font-mono">
                      {editingEntry ? 'Edit Watchlist Entry' : 'Add Local Watchlist Entry'}
                    </h3>
                    <button onClick={() => setIsModalOpen(false)} className="text-[var(--text-3)] hover:text-[var(--text-1)]">✕</button>
                  </div>

                  <form onSubmit={handleSave} className="space-y-4 text-xs font-mono">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[10px] uppercase text-[var(--text-2)] mb-1">Document Number *</label>
                        <Input
                          required
                          placeholder="e.g. E88920194"
                          value={formData.documentNumber}
                          onChange={(e) => setFormData({ ...formData, documentNumber: e.target.value })}
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] uppercase text-[var(--text-2)] mb-1">Full Name</label>
                        <Input
                          placeholder="e.g. Alexander Rostov"
                          value={formData.fullName || ''}
                          onChange={(e) => setFormData({ ...formData, fullName: e.target.value })}
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-3">
                      <div>
                        <label className="block text-[10px] uppercase text-[var(--text-2)] mb-1">Date of Birth</label>
                        <Input
                          type="date"
                          value={formData.dateOfBirth || ''}
                          onChange={(e) => setFormData({ ...formData, dateOfBirth: e.target.value })}
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] uppercase text-[var(--text-2)] mb-1">Nationality</label>
                        <Input
                          placeholder="USA / GBR"
                          value={formData.nationality || ''}
                          onChange={(e) => setFormData({ ...formData, nationality: e.target.value })}
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] uppercase text-[var(--text-2)] mb-1">Expires At</label>
                        <Input
                          type="date"
                          value={formData.expiresAt || ''}
                          onChange={(e) => setFormData({ ...formData, expiresAt: e.target.value })}
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[10px] uppercase text-[var(--text-2)] mb-1">Reason *</label>
                        <Input
                          required
                          value={formData.reason}
                          onChange={(e) => setFormData({ ...formData, reason: e.target.value })}
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] uppercase text-[var(--text-2)] mb-1">Risk Level</label>
                        <select
                          className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface-raised)] px-3 py-2 text-xs text-[var(--text-1)]"
                          value={formData.riskLevel}
                          onChange={(e) => setFormData({ ...formData, riskLevel: e.target.value as RiskLevel })}
                        >
                          <option value="CRITICAL">CRITICAL</option>
                          <option value="HIGH">HIGH</option>
                          <option value="MEDIUM">MEDIUM</option>
                          <option value="LOW">LOW</option>
                        </select>
                      </div>
                    </div>

                    <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border)]">
                      <Button variant="ghost" size="sm" type="button" onClick={() => setIsModalOpen(false)}>Cancel</Button>
                      <Button variant="primary" size="sm" type="submit" loading={submitting}>
                        {editingEntry ? 'Save Changes' : 'Add Entry'}
                      </Button>
                    </div>
                  </form>
                </Card>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* CSV Import Modal */}
        <AnimatePresence>
          {isCsvModalOpen && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
              <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }} className="w-full max-w-2xl">
                <Card className="p-6 border-[var(--border-accent)] shadow-2xl space-y-4 font-mono text-xs">
                  <div className="flex items-center justify-between pb-3 border-b border-[var(--border)]">
                    <h3 className="text-sm font-bold text-[var(--text-1)] uppercase">Import Local Watchlist CSV</h3>
                    <button onClick={() => setIsCsvModalOpen(false)} className="text-[var(--text-3)] hover:text-[var(--text-1)]">✕</button>
                  </div>

                  <form onSubmit={handleCsvImport} className="space-y-3">
                    <div>
                      <label className="block text-[10px] uppercase text-[var(--text-2)] mb-1">Upload CSV File (optional)</label>
                      <input type="file" accept=".csv,text/csv" onChange={handleCsvFile} className="text-xs text-[var(--text-2)]" />
                    </div>
                    <div>
                      <label className="block text-[10px] uppercase text-[var(--text-2)] mb-1">CSV Content</label>
                      <textarea
                        rows={6}
                        value={csvText}
                        onChange={(e) => setCsvText(e.target.value)}
                        className="w-full p-3 rounded-lg bg-[var(--surface-raised)] border border-[var(--border)] text-[var(--text-1)] font-mono text-xs"
                      />
                    </div>
                    <div className="flex justify-end gap-2">
                      <Button variant="ghost" size="sm" type="button" onClick={() => setIsCsvModalOpen(false)}>Close</Button>
                      <Button variant="primary" size="sm" type="submit" loading={submitting}>Run CSV Import</Button>
                    </div>
                  </form>

                  {importReport && (
                    <div className="p-3 rounded-xl bg-[var(--surface-raised)] border border-[var(--border)] space-y-2">
                      <div className="font-bold text-[var(--text-1)]">
                        Import Summary: {importReport.importedCount}/{importReport.totalRows} imported · {importReport.skippedCount} errors
                      </div>
                      {importReport.errors.length > 0 && (
                        <div className="max-h-40 overflow-y-auto space-y-1 text-[var(--threat)]">
                          {importReport.errors.map((err, i) => (
                            <div key={i}>Row {err.row} ({err.documentNumber || 'no doc#'}): {err.error}</div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </Card>
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
};

export const WatchlistManagementPage: React.FC = () => <WatchlistManagementPanel />;
export default WatchlistManagementPage;
