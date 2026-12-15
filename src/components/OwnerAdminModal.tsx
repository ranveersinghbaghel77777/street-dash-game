import {
  CheckCircle2,
  Clock,
  DollarSign,
  ExternalLink,
  Inbox,
  Mail,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { OWNER_EMAIL } from '../firebase';
import {
  deleteFeedbackItem,
  fetchOwnerFeedbackInbox,
  fetchOwnerStats,
  updateFeedbackTriage,
  type CloudFeedbackRecord,
  type CloudFeedbackStatus,
  type OwnerDashboardStats,
} from '../game/CloudSync';
import { isAdSenseConfigured } from './AdBannerSlot';

interface OwnerAdminModalProps {
  onClose: () => void;
}

type AdminTab = 'inbox' | 'portal';
type StatusFilter = 'all' | CloudFeedbackStatus;

function formatDate(ms: number): string {
  try {
    return new Date(ms).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function OwnerAdminModal({ onClose }: OwnerAdminModalProps) {
  const [activeTab, setActiveTab] = useState<AdminTab>('inbox');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [items, setItems] = useState<CloudFeedbackRecord[]>([]);
  const [stats, setStats] = useState<OwnerDashboardStats | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});

  const loadAll = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const [inbox, ownerStats] = await Promise.all([
        fetchOwnerFeedbackInbox(80),
        fetchOwnerStats(),
      ]);
      setItems(inbox);
      setStats(ownerStats);
    } catch (err) {
      setErrorMsg(
        err instanceof Error && err.message.includes('permission')
          ? 'Only the verified game owner account can load this inbox.'
          : 'Could not load feedback inbox right now. Please refresh.'
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (!q) return true;
      return (
        item.authorName.toLowerCase().includes(q) ||
        item.authorEmail.toLowerCase().includes(q) ||
        item.summary.toLowerCase().includes(q) ||
        item.requestedChange.toLowerCase().includes(q) ||
        item.rawMessage.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
      );
    });
  }, [items, statusFilter, searchQuery]);

  const newCount = useMemo(() => items.filter((i) => i.status === 'new').length, [items]);

  const handleUpdateStatus = async (item: CloudFeedbackRecord, nextStatus: CloudFeedbackStatus) => {
    setBusyId(item.id);
    try {
      const note = noteDrafts[item.id] ?? item.ownerNote ?? '';
      await updateFeedbackTriage(item.id, nextStatus, note);
      setItems((prev) =>
        prev.map((row) =>
          row.id === item.id ? { ...row, status: nextStatus, ownerNote: note } : row
        )
      );
    } catch {
      setErrorMsg('Failed to update feedback status.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (id: string) => {
    setBusyId(id);
    try {
      await deleteFeedbackItem(id);
      setItems((prev) => prev.filter((row) => row.id !== id));
    } catch {
      setErrorMsg('Failed to delete feedback item.');
    } finally {
      setBusyId(null);
    }
  };

  const adsenseLive = isAdSenseConfigured();

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="owner-admin-title"
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#090D1A]/86 p-3 sm:p-5"
    >
      <div className="animate-pop-in flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border-[3px] border-[#0F172A] bg-[#172038] shadow-[0_12px_0_#0B1020]">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b-2 border-[#0F172A] bg-[#10172B] px-4 py-3.5 sm:px-5">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border-2 border-[#0F172A] bg-[#163129]">
              <ShieldCheck className="h-5 w-5 text-[#4ADE80]" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2
                id="owner-admin-title"
                className="font-display text-lg sm:text-xl font-extrabold text-white truncate"
              >
                OWNER CONTROL CENTER
              </h2>
              <div className="text-xs font-semibold text-slate-300 truncate">
                Owner: {OWNER_EMAIL}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              aria-label="Refresh owner inbox"
              onClick={() => void loadAll()}
              disabled={isLoading}
              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border-2 border-[#0F172A] bg-[#1D2847] text-white hover:bg-[#27365E] disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Close owner control center"
              onClick={onClose}
              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border-2 border-[#0F172A] bg-[#263252] text-white hover:bg-[#334470]"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="border-b border-slate-800 bg-[#131C33] px-4 py-2.5 sm:px-5">
          <div className="grid grid-cols-2 gap-2 rounded-2xl border-2 border-[#0F172A] bg-[#0D1324] p-1">
            <button
              type="button"
              onClick={() => setActiveTab('inbox')}
              className={`font-display flex min-h-[38px] cursor-pointer items-center justify-center gap-2 rounded-xl px-3 py-1.5 text-xs sm:text-sm font-extrabold transition-colors whitespace-nowrap ${
                activeTab === 'inbox'
                  ? 'bg-[#FACC15] text-[#0F172A]'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Inbox className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Player Feedback ({newCount} New)</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('portal')}
              className={`font-display flex min-h-[38px] cursor-pointer items-center justify-center gap-2 rounded-xl px-3 py-1.5 text-xs sm:text-sm font-extrabold transition-colors whitespace-nowrap ${
                activeTab === 'portal'
                  ? 'bg-[#38BDF8] text-[#090D1A]'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <DollarSign className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Ads, Google &amp; Security</span>
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-5">
          {errorMsg && (
            <div className="mb-3 rounded-xl border border-rose-500/40 bg-rose-950/50 px-3.5 py-2.5 text-xs font-semibold text-rose-200">
              {errorMsg}
            </div>
          )}

          {activeTab === 'inbox' ? (
            <div className="space-y-3">
              {/* Filter + Search Bar */}
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap gap-1.5">
                  {(['all', 'new', 'reviewed', 'resolved'] as StatusFilter[]).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStatusFilter(st)}
                      className={`cursor-pointer rounded-xl border px-3 py-1.5 text-xs font-bold capitalize transition-colors ${
                        statusFilter === st
                          ? 'border-[#FACC15] bg-[#2B2616] text-[#FACC15]'
                          : 'border-slate-700 bg-[#10172B] text-slate-300 hover:text-white'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>

                <div className="relative flex-1 sm:max-w-[240px]">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search Gmail, issue..."
                    aria-label="Search player feedback"
                    className="h-9 w-full rounded-xl border border-slate-700 bg-[#0B1222] pl-9 pr-3 text-xs text-white placeholder-slate-400 outline-none focus:border-[#38BDF8]"
                  />
                </div>
              </div>

              {isLoading ? (
                <div className="py-12 text-center text-sm font-semibold text-slate-300">
                  Loading player feedback from secure cloud...
                </div>
              ) : filteredItems.length === 0 ? (
                <div className="rounded-2xl border-2 border-[#253358] bg-[#10172B] px-5 py-10 text-center">
                  <Inbox className="mx-auto h-8 w-8 text-slate-400" aria-hidden="true" />
                  <h3 className="font-display mt-2 text-base font-extrabold text-white">
                    No Feedback Matching Filter
                  </h3>
                  <p className="mt-1 text-xs text-slate-400">
                    Whenever any Gmail-signed player shares feedback in the game chatbot, it arrives directly here with their email and gameplay context.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredItems.map((item) => {
                    const isBusy = busyId === item.id;
                    return (
                      <div
                        key={item.id}
                        data-testid="owner-feedback-card"
                        className={`rounded-2xl border-2 p-4 ${
                          item.status === 'new'
                            ? 'border-[#FACC15]/70 bg-[#1B2239]'
                            : item.status === 'resolved'
                              ? 'border-[#22C55E]/50 bg-[#12262A]'
                              : 'border-[#253358] bg-[#10172B]'
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                              <span className="font-display font-extrabold text-white">
                                {item.authorName}
                              </span>
                              <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#38BDF8]">
                                <Mail className="h-3 w-3 shrink-0" aria-hidden="true" />
                                <span>{item.authorEmail}</span>
                              </span>
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] font-semibold text-slate-400">
                              <span className="text-[#FACC15]">{item.category}</span>
                              <span>·</span>
                              <span className="capitalize">{item.severity} priority</span>
                              {item.contextLabel && (
                                <>
                                  <span>·</span>
                                  <span>{item.contextLabel}</span>
                                </>
                              )}
                              <span>·</span>
                              <span className="inline-flex items-center gap-1">
                                <Clock className="h-3 w-3" aria-hidden="true" />
                                {formatDate(item.createdAtMs)}
                              </span>
                            </div>
                          </div>

                          <span
                            className={`text-[11px] font-extrabold uppercase ${
                              item.status === 'new'
                                ? 'text-[#FACC15]'
                                : item.status === 'resolved'
                                  ? 'text-[#4ADE80]'
                                  : 'text-[#38BDF8]'
                            }`}
                          >
                            {item.status}
                          </span>
                        </div>

                        <p className="mt-2.5 text-sm font-bold text-white">{item.summary}</p>
                        <p className="mt-1 text-xs leading-relaxed text-slate-200">
                          <strong>Requested change:</strong> {item.requestedChange}
                        </p>
                        {item.rawMessage !== item.summary && (
                          <p className="mt-1 rounded-lg bg-[#0B1122] px-2.5 py-1.5 text-xs text-slate-300">
                            &ldquo;{item.rawMessage}&rdquo;
                          </p>
                        )}

                        <div className="mt-3 flex flex-col gap-2 border-t border-slate-800 pt-2.5 sm:flex-row sm:items-center">
                          <input
                            type="text"
                            value={noteDrafts[item.id] ?? item.ownerNote ?? ''}
                            onChange={(e) =>
                              setNoteDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                            }
                            placeholder="Add private owner note..."
                            maxLength={400}
                            className="h-9 flex-1 rounded-xl border border-slate-700 bg-[#0B1222] px-3 text-xs text-white placeholder-slate-400 outline-none focus:border-[#FACC15]"
                          />
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleUpdateStatus(item, 'reviewed')}
                              className="cursor-pointer rounded-xl border border-[#38BDF8]/50 bg-[#0E243B] px-2.5 py-1.5 text-xs font-bold text-[#7DD3FC] hover:bg-[#153554] disabled:opacity-50"
                            >
                              Reviewed
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleUpdateStatus(item, 'resolved')}
                              className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-[#22C55E]/50 bg-[#0D2E20] px-2.5 py-1.5 text-xs font-bold text-[#86EFAC] hover:bg-[#144330] disabled:opacity-50"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Fixed</span>
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              aria-label={`Delete feedback from ${item.authorName}`}
                              onClick={() => void handleDelete(item.id)}
                              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-slate-700 bg-[#141E36] text-slate-400 hover:text-rose-400 disabled:opacity-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {/* Live KPI Summary */}
              <div className="grid grid-cols-3 gap-2.5 text-center">
                <div className="rounded-2xl border-2 border-[#0F172A] bg-[#10172B] p-3">
                  <Users className="mx-auto h-4 w-4 text-[#38BDF8]" aria-hidden="true" />
                  <div className="font-display mt-1 text-xl font-extrabold text-white tabular-nums">
                    {stats?.totalPlayers ?? '—'}
                  </div>
                  <div className="text-[11px] font-bold text-slate-400 uppercase">Players</div>
                </div>
                <div className="rounded-2xl border-2 border-[#0F172A] bg-[#10172B] p-3">
                  <Inbox className="mx-auto h-4 w-4 text-[#FACC15]" aria-hidden="true" />
                  <div className="font-display mt-1 text-xl font-extrabold text-[#FACC15] tabular-nums">
                    {stats?.totalFeedback ?? items.length}
                  </div>
                  <div className="text-[11px] font-bold text-slate-400 uppercase">Feedbacks</div>
                </div>
                <div className="rounded-2xl border-2 border-[#0F172A] bg-[#10172B] p-3">
                  <ShieldCheck className="mx-auto h-4 w-4 text-[#4ADE80]" aria-hidden="true" />
                  <div className="font-display mt-1 text-xl font-extrabold text-[#4ADE80] tabular-nums">
                    {stats?.leaderboardCount ?? '—'}
                  </div>
                  <div className="text-[11px] font-bold text-slate-400 uppercase">Ranked</div>
                </div>
              </div>

              {/* Monetization Setup Guide */}
              <div className="rounded-2xl border-2 border-[#253358] bg-[#10172B] p-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-base font-extrabold text-white">
                    1. Google AdSense Monetization (Earn Money from Ads)
                  </h3>
                  <span
                    className={`text-xs font-extrabold uppercase ${
                      adsenseLive ? 'text-[#4ADE80]' : 'text-[#FACC15]'
                    }`}
                  >
                    {adsenseLive ? 'Live' : 'Ready to Connect'}
                  </span>
                </div>
                <ol className="mt-2.5 list-decimal space-y-1.5 pl-5 text-xs leading-relaxed text-slate-300">
                  <li>
                    Deploy your website and apply free at{' '}
                    <a
                      href="https://adsense.google.com"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-0.5 font-bold text-[#38BDF8] underline"
                    >
                      adsense.google.com
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </a>
                    .
                  </li>
                  <li>
                    Add your Publisher ID as <code className="text-[#FACC15]">VITE_ADSENSE_CLIENT_ID</code> (format{' '}
                    <code>ca-pub-xxxxxxxxxxxxxxxx</code>) and ad unit IDs as{' '}
                    <code className="text-[#FACC15]">VITE_ADSENSE_SLOT_BANNER</code> /{' '}
                    <code className="text-[#FACC15]">VITE_ADSENSE_SLOT_REWARD</code>.
                  </li>
                  <li>
                    Banner ads on the Login Portal &amp; Game Over screen plus the <strong>+100 Coin Sponsor Break</strong> automatically serve live Google ads once connected.
                  </li>
                </ol>
              </div>

              {/* Free Google Publishing & PWA Guide */}
              <div className="rounded-2xl border-2 border-[#253358] bg-[#10172B] p-4">
                <h3 className="font-display text-base font-extrabold text-white">
                  2. Publish Free on Google (Zero $25 Play Store Fee)
                </h3>
                <ul className="mt-2 list-disc space-y-1.5 pl-5 text-xs leading-relaxed text-slate-300">
                  <li>
                    <strong>Google Search SEO Ready:</strong> Rich meta tags, OpenGraph social cards, Schema.org <code>VideoGame</code> JSON-LD, <code>robots.txt</code>, and <code>sitemap.xml</code> are included.
                  </li>
                  <li>
                    <strong>Installable Mobile App (PWA):</strong> Android &amp; iPhone visitors can tap <strong>Install App</strong> straight from Chrome/Safari to add Street Dash to their home screen—completely free!
                  </li>
                  <li>
                    Submit your published URL in{' '}
                    <a
                      href="https://search.google.com/search-console"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-0.5 font-bold text-[#38BDF8] underline"
                    >
                      Google Search Console
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </a>{' '}
                    to appear in Google Search results.
                  </li>
                </ul>
              </div>

              {/* Security Verification Summary */}
              <div className="rounded-2xl border-2 border-[#22C55E]/40 bg-[#112426] p-4">
                <h3 className="font-display text-base font-extrabold text-[#86EFAC]">
                  3. Security &amp; Anti-Cheat Safeguards Active
                </h3>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-slate-200">
                  <li>Verified Google Sign-In required before playing or submitting scores/feedback.</li>
                  <li>Strict Firestore rules isolate private emails &amp; player profiles from other users.</li>
                  <li>Server-enforced bounds cap coins, scores, valid skins, and daily rewarded-ad claims (max 5/day).</li>
                  <li>API rate limiting and security headers protect the backend feedback service.</li>
                </ul>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
