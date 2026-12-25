import { useEffect, useRef, useState } from 'preact/hooks';
import type { BridgeClient } from '../../core/bridge-client';
import type {
  MemoryChatHit,
  MemoryDoc,
  MemoryDocTier,
  MemoryJobSummary,
  MemoryOverview,
  MemoryScopeDetail,
  MemorySearchHit,
  MemorySearchResult,
  MemoryThreadSummary,
  MemoryType,
} from '../../shared/protocol';
import {
  Badge,
  Button,
  Card,
  Dialog,
  Divider,
  Dot,
  EmptyState,
  InlineActions,
  Input,
  MetaText,
  Row,
  ScrollArea,
  Section,
  Segmented,
  Split,
  Stack,
  Tabs,
  TextArea,
} from '../../ui/kit';
import type { SegmentedOption, TabItem, Tone } from '../../ui/kit';
import type { ToastTone } from '../../ui/portal';

export interface MemoryModalViewProps {
  bridge: BridgeClient;
  onClose: () => void;
  onToast?: (message: string, tone?: ToastTone) => void;
}

type MemoryTab = 'scopes' | 'search' | 'add' | 'jobs';

interface SaveFactResponse {
  ok: boolean;
  scopeId?: string;
  relPath?: string;
}

interface TriggerJobResponse {
  ok: boolean;
  action?: string;
}

interface PendingJump {
  scopeId: string;
  docId: string;
  relPath: string;
}

type PendingSwitch =
  | { kind: 'doc'; doc: MemoryDoc }
  | { kind: 'scope'; scopeId: string }
  | { kind: 'jump'; hit: MemorySearchHit };

const TIER_ORDER: ReadonlyArray<MemoryDocTier> = ['core', 'topic', 'learned', 'rollout', 'archive'];

const TIER_LABELS: Readonly<Record<MemoryDocTier, string>> = {
  core: 'Core',
  topic: 'Topics',
  learned: 'Learned',
  rollout: 'Rollouts',
  archive: 'Archive (Read-only)',
};

const MEMORY_TYPE_OPTIONS: ReadonlyArray<SegmentedOption<MemoryType>> = [
  { value: 'user', label: 'User' },
  { value: 'feedback', label: 'Feedback' },
  { value: 'project', label: 'Project' },
  { value: 'reference', label: 'Reference' },
];

const SEARCH_DEBOUNCE_MS = 220;

function formatShortTime(raw: number | string | null | undefined): string {
  if (raw === null || raw === undefined || raw === '') return '';
  let ms: number;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw <= 0) return '';
    ms = raw < 1e11 ? raw * 1000 : raw;
  } else {
    const trimmed = raw.trim();
    if (!trimmed) return '';
    if (/^\d+$/.test(trimmed)) {
      const num = Number(trimmed);
      if (!Number.isFinite(num) || num <= 0) return '';
      ms = num < 1e11 ? num * 1000 : num;
    } else {
      ms = Date.parse(trimmed);
      if (!Number.isFinite(ms)) return raw;
    }
  }
  const diffMin = Math.round((Date.now() - ms) / 60000);
  if (diffMin < 1) return 'just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.round(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  return new Date(ms).toLocaleDateString();
}

function docTypeTone(docType: MemoryType | null): Tone {
  if (docType === 'user') return 'accent';
  if (docType === 'feedback') return 'warning';
  if (docType === 'project') return 'success';
  return 'neutral';
}

function jobStatusTone(status: string): Tone {
  const lower = status.toLowerCase();
  if (lower === 'done' || lower === 'completed' || lower === 'ok' || lower === 'succeeded') {
    return 'success';
  }
  if (lower === 'failed' || lower === 'error') return 'danger';
  if (lower === 'running' || lower === 'active' || lower === 'queued' || lower === 'pending') {
    return 'warning';
  }
  return 'neutral';
}

function isMemoryMdDoc(doc: MemoryDoc): boolean {
  return doc.relPath.replaceAll('\\', '/').toLowerCase() === 'memory.md';
}

function groupDocsByTier(docs: ReadonlyArray<MemoryDoc>): Array<{ tier: MemoryDocTier; docs: MemoryDoc[] }> {
  const buckets = new Map<MemoryDocTier, MemoryDoc[]>();
  for (const tier of TIER_ORDER) {
    buckets.set(tier, []);
  }
  for (const doc of docs) {
    const list = buckets.get(doc.tier) ?? [];
    list.push(doc);
    buckets.set(doc.tier, list);
  }
  const result: Array<{ tier: MemoryDocTier; docs: MemoryDoc[] }> = [];
  for (const tier of TIER_ORDER) {
    const list = buckets.get(tier);
    if (list && list.length > 0) {
      result.push({ tier, docs: list });
    }
  }
  return result;
}

export function MemoryModalView({ bridge, onClose, onToast }: MemoryModalViewProps) {
  const [tab, setTab] = useState<MemoryTab>('scopes');
  const [overview, setOverview] = useState<MemoryOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  const [selectedScopeId, setSelectedScopeId] = useState<string | null>(null);
  const [scopeDetail, setScopeDetail] = useState<MemoryScopeDetail | null>(null);
  const [scopeLoading, setScopeLoading] = useState(false);
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [draftContent, setDraftContent] = useState('');
  const [docBusy, setDocBusy] = useState<'save' | 'delete' | null>(null);
  const [confirmDeleteDocId, setConfirmDeleteDocId] = useState<string | null>(null);
  const [pendingSwitch, setPendingSwitch] = useState<PendingSwitch | null>(null);
  const [docNotice, setDocNotice] = useState<{ tone: Tone; text: string } | null>(null);
  const [jobBusy, setJobBusy] = useState<string | null>(null);
  const [jobNotice, setJobNotice] = useState<{ tone: Tone; text: string } | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchResult, setSearchResult] = useState<MemorySearchResult | null>(null);

  const [factScope, setFactScope] = useState('');
  const [factType, setFactType] = useState<MemoryType>('project');
  const [factTitle, setFactTitle] = useState('');
  const [factBody, setFactBody] = useState('');
  const [factWhy, setFactWhy] = useState('');
  const [factSaving, setFactSaving] = useState(false);
  const [factNotice, setFactNotice] = useState<{ tone: Tone; text: string } | null>(null);

  const aliveRef = useRef(true);
  const scopeSeqRef = useRef(0);
  const searchSeqRef = useRef(0);
  const pendingJumpRef = useRef<PendingJump | null>(null);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  const loadOverview = async (keepSelection = true): Promise<MemoryOverview | null> => {
    try {
      const res = await bridge.memoryRequest<MemoryOverview>({
        method: 'GET',
        path: '/api/overview',
      });
      if (!aliveRef.current) return null;
      if (res.status === 503) {
        setOffline(true);
        setErrorText(null);
        setLoading(false);
        return null;
      }
      if (!res.ok || !res.data) {
        setOffline(false);
        setErrorText(res.error || 'Failed to load memory overview.');
        setLoading(false);
        return null;
      }
      setOffline(false);
      setErrorText(null);
      setOverview(res.data);
      setLoading(false);
      const scopes = res.data.scopes;
      if (scopes.length > 0) {
        setSelectedScopeId((prev) => {
          if (keepSelection && prev && scopes.some((s) => s.scopeId === prev)) {
            return prev;
          }
          return scopes[0]?.scopeId ?? null;
        });
        setFactScope((prev) => (prev.trim() ? prev : (scopes[0]?.scopeId ?? '')));
      } else {
        setSelectedScopeId(null);
        setScopeDetail(null);
      }
      return res.data;
    } catch (err) {
      if (!aliveRef.current) return null;
      setErrorText(err instanceof Error ? err.message : 'Memory bridge error.');
      setLoading(false);
      return null;
    }
  };

  const loadScope = async (
    scopeId: string,
    preferredDoc?: { docId?: string; relPath?: string },
    opts?: { preserveNotice?: boolean },
  ): Promise<void> => {
    const seq = scopeSeqRef.current + 1;
    scopeSeqRef.current = seq;
    setScopeLoading(true);
    if (!opts?.preserveNotice) {
      setDocNotice(null);
    }
    setConfirmDeleteDocId(null);
    try {
      const res = await bridge.memoryRequest<MemoryScopeDetail>({
        method: 'GET',
        path: `/api/scope?id=${encodeURIComponent(scopeId)}`,
      });
      if (!aliveRef.current || scopeSeqRef.current !== seq) return;
      if (res.status === 503) {
        setOffline(true);
        setScopeLoading(false);
        return;
      }
      if (!res.ok || !res.data) {
        setDocNotice({ tone: 'danger', text: res.error || 'Failed to load scope.' });
        setScopeLoading(false);
        return;
      }
      const detail = res.data;
      setScopeDetail(detail);
      setScopeLoading(false);
      const jump = pendingJumpRef.current;
      const targetDocId = jump && jump.scopeId === scopeId ? jump.docId : preferredDoc?.docId;
      const targetRelPath = jump && jump.scopeId === scopeId ? jump.relPath : preferredDoc?.relPath;
      if (jump && jump.scopeId === scopeId) {
        pendingJumpRef.current = null;
      }
      const matched = detail.docs.find(
        (d) =>
          (targetDocId && d.docId === targetDocId) ||
          (targetRelPath && d.relPath === targetRelPath),
      ) ?? detail.docs.find((d) => isMemoryMdDoc(d)) ?? detail.docs[0] ?? null;
      setSelectedDocId(matched?.docId ?? null);
      setDraftContent(matched ? (matched.raw || matched.body) : '');
    } catch (err) {
      if (!aliveRef.current || scopeSeqRef.current !== seq) return;
      setDocNotice({ tone: 'danger', text: err instanceof Error ? err.message : 'Failed to load scope.' });
      setScopeLoading(false);
    }
  };

  useEffect(() => {
    void loadOverview(false);
  }, [bridge]);

  useEffect(() => {
    if (!selectedScopeId || offline) return;
    void loadScope(selectedScopeId);
  }, [selectedScopeId, offline]);

  useEffect(() => {
    if (tab !== 'search' || offline) return;
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      searchSeqRef.current += 1;
      setSearchLoading(false);
      setSearchError(null);
      setSearchResult(null);
      return;
    }
    const seq = searchSeqRef.current + 1;
    searchSeqRef.current = seq;
    setSearchLoading(true);
    setSearchError(null);
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const res = await bridge.memoryRequest<MemorySearchResult>({
            method: 'GET',
            path: `/api/search?q=${encodeURIComponent(trimmed)}&includePastChats=1&limit=20`,
          });
          if (!aliveRef.current || searchSeqRef.current !== seq) return;
          if (res.status === 503) {
            setOffline(true);
            setSearchLoading(false);
            return;
          }
          if (!res.ok || !res.data) {
            setSearchError(res.error || 'Search failed.');
            setSearchLoading(false);
            return;
          }
          setSearchResult(res.data);
          setSearchLoading(false);
        } catch (err) {
          if (!aliveRef.current || searchSeqRef.current !== seq) return;
          setSearchError(err instanceof Error ? err.message : 'Search error.');
          setSearchLoading(false);
        }
      })();
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [searchQuery, tab, offline, bridge]);

  const activeDoc = scopeDetail?.docs.find((d) => d.docId === selectedDocId) ?? null;
  const activeDocOriginal = activeDoc ? (activeDoc.raw || activeDoc.body) : '';
  const isArchiveDoc = activeDoc?.tier === 'archive';
  const isMemoryDoc = activeDoc ? isMemoryMdDoc(activeDoc) : false;
  const isDocDirty = Boolean(activeDoc && !isArchiveDoc && draftContent !== activeDocOriginal);

  const selectDoc = (doc: MemoryDoc): void => {
    setSelectedDocId(doc.docId);
    setDraftContent(doc.raw || doc.body);
    setConfirmDeleteDocId(null);
    setPendingSwitch(null);
    setDocNotice(null);
  };

  const requestSelectDoc = (doc: MemoryDoc): void => {
    if (doc.docId === selectedDocId) return;
    if (isDocDirty) {
      setPendingSwitch({ kind: 'doc', doc });
      return;
    }
    selectDoc(doc);
  };

  const requestSelectScope = (scopeId: string): void => {
    if (scopeId === selectedScopeId) return;
    if (isDocDirty) {
      setPendingSwitch({ kind: 'scope', scopeId });
      return;
    }
    setPendingSwitch(null);
    setSelectedScopeId(scopeId);
    setFactScope(scopeId);
  };

  const executeJumpToMemoryHit = (hit: MemorySearchHit): void => {
    pendingJumpRef.current = {
      scopeId: hit.scopeId,
      docId: hit.docId,
      relPath: hit.relPath,
    };
    setPendingSwitch(null);
    setTab('scopes');
    if (selectedScopeId === hit.scopeId) {
      void loadScope(hit.scopeId, { docId: hit.docId, relPath: hit.relPath });
    } else {
      setSelectedScopeId(hit.scopeId);
    }
  };

  const confirmDiscardAndSwitch = (): void => {
    const pending = pendingSwitch;
    if (!pending) return;
    setPendingSwitch(null);
    if (pending.kind === 'doc') {
      selectDoc(pending.doc);
      return;
    }
    if (pending.kind === 'scope') {
      setSelectedScopeId(pending.scopeId);
      setFactScope(pending.scopeId);
      return;
    }
    executeJumpToMemoryHit(pending.hit);
  };

  const handleSaveDoc = async (): Promise<void> => {
    if (!selectedScopeId || !activeDoc || isArchiveDoc || docBusy) return;
    if (isMemoryDoc && !draftContent.trim()) {
      setDocNotice({ tone: 'danger', text: 'MEMORY.md cannot be empty.' });
      onToast?.('MEMORY.md cannot be empty.', 'danger');
      return;
    }
    setDocBusy('save');
    setDocNotice(null);
    try {
      const res = await bridge.memoryRequest<{ ok: boolean; relPath?: string }>({
        method: 'POST',
        path: '/api/doc/save',
        body: {
          scopeId: selectedScopeId,
          relPath: activeDoc.relPath,
          content: draftContent,
        },
      });
      if (!aliveRef.current) return;
      if (res.status === 503) {
        setOffline(true);
        setDocBusy(null);
        onToast?.('Memory daemon offline', 'danger');
        return;
      }
      if (!res.ok) {
        const message = res.error || 'Failed to save document.';
        setDocNotice({ tone: 'danger', text: message });
        onToast?.(message, 'danger');
        setDocBusy(null);
        return;
      }
      const message = `Saved ${activeDoc.relPath}`;
      setPendingSwitch(null);
      setDocNotice({ tone: 'success', text: message });
      onToast?.(message, 'success');
      setDocBusy(null);
      await loadScope(
        selectedScopeId,
        { docId: activeDoc.docId, relPath: activeDoc.relPath },
        { preserveNotice: true },
      );
      void loadOverview(true);
    } catch (err) {
      if (!aliveRef.current) return;
      const message = err instanceof Error ? err.message : 'Save failed.';
      setDocNotice({ tone: 'danger', text: message });
      onToast?.(message, 'danger');
      setDocBusy(null);
    }
  };

  const handleDeleteDoc = async (): Promise<void> => {
    if (!selectedScopeId || !activeDoc || isArchiveDoc || isMemoryDoc || docBusy) return;
    if (confirmDeleteDocId !== activeDoc.docId) {
      setConfirmDeleteDocId(activeDoc.docId);
      return;
    }
    setDocBusy('delete');
    setDocNotice(null);
    setConfirmDeleteDocId(null);
    try {
      const res = await bridge.memoryRequest<{ ok: boolean }>({
        method: 'POST',
        path: '/api/doc/delete',
        body: {
          scopeId: selectedScopeId,
          relPath: activeDoc.relPath,
        },
      });
      if (!aliveRef.current) return;
      if (res.status === 503) {
        setOffline(true);
        setDocBusy(null);
        onToast?.('Memory daemon offline', 'danger');
        return;
      }
      if (!res.ok) {
        const message = res.error || 'Failed to delete document.';
        setDocNotice({ tone: 'danger', text: message });
        onToast?.(message, 'danger');
        setDocBusy(null);
        return;
      }
      const message = `Deleted ${activeDoc.relPath}`;
      setPendingSwitch(null);
      setDocNotice({ tone: 'success', text: message });
      onToast?.(message, 'success');
      setDocBusy(null);
      await loadScope(selectedScopeId, undefined, { preserveNotice: true });
      void loadOverview(true);
    } catch (err) {
      if (!aliveRef.current) return;
      const message = err instanceof Error ? err.message : 'Delete failed.';
      setDocNotice({ tone: 'danger', text: message });
      onToast?.(message, 'danger');
      setDocBusy(null);
    }
  };

  const triggerJob = async (
    action: 'dream_now' | 'reindex_all' | 'extract_recent',
    scopeId?: string,
  ): Promise<void> => {
    if (jobBusy) return;
    setJobBusy(action);
    setJobNotice(null);
    try {
      const body = scopeId ? { action, scopeId } : { action };
      const res = await bridge.memoryRequest<TriggerJobResponse>({
        method: 'POST',
        path: '/api/job/trigger',
        body,
      });
      if (!aliveRef.current) return;
      if (res.status === 503) {
        setOffline(true);
        setJobBusy(null);
        onToast?.('Memory daemon offline', 'danger');
        return;
      }
      if (!res.ok) {
        const message = res.error || `Failed to trigger ${action}.`;
        setJobNotice({ tone: 'danger', text: message });
        onToast?.(message, 'danger');
        setJobBusy(null);
        return;
      }
      const label = action === 'dream_now'
        ? 'Dream queued'
        : action === 'reindex_all'
          ? 'Reindex complete'
          : 'Extraction queued';
      setJobNotice({ tone: 'success', text: label });
      onToast?.(label, 'success');
      setJobBusy(null);
      await loadOverview(true);
    } catch (err) {
      if (!aliveRef.current) return;
      const message = err instanceof Error ? err.message : 'Job trigger failed.';
      setJobNotice({ tone: 'danger', text: message });
      onToast?.(message, 'danger');
      setJobBusy(null);
    }
  };

  const handleSaveFact = async (event: Event): Promise<void> => {
    event.preventDefault();
    const scope = factScope.trim();
    const fact = factBody.trim();
    if (!scope || fact.length < 3 || factSaving) return;
    setFactSaving(true);
    setFactNotice(null);
    try {
      const res = await bridge.memoryRequest<SaveFactResponse>({
        method: 'POST',
        path: '/api/save-fact',
        body: {
          scopeId: scope,
          type: factType,
          title: factTitle.trim() || undefined,
          fact,
          why: factWhy.trim() || undefined,
        },
      });
      if (!aliveRef.current) return;
      if (res.status === 503) {
        setOffline(true);
        setFactSaving(false);
        onToast?.('Memory daemon offline', 'danger');
        return;
      }
      if (!res.ok) {
        const message = res.error || 'Failed to save fact.';
        setFactNotice({ tone: 'danger', text: message });
        onToast?.(message, 'danger');
        setFactSaving(false);
        return;
      }
      const savedTarget = res.data?.relPath ?? res.data?.scopeId ?? scope;
      const message = `Saved to ${savedTarget}`;
      setFactNotice({ tone: 'success', text: message });
      onToast?.(message, 'success');
      setFactTitle('');
      setFactBody('');
      setFactWhy('');
      setFactSaving(false);
      await loadOverview(true);
      if (selectedScopeId && (selectedScopeId === scope || selectedScopeId === res.data?.scopeId)) {
        void loadScope(selectedScopeId);
      }
    } catch (err) {
      if (!aliveRef.current) return;
      const message = err instanceof Error ? err.message : 'Save fact failed.';
      setFactNotice({ tone: 'danger', text: message });
      onToast?.(message, 'danger');
      setFactSaving(false);
    }
  };

  const jumpToMemoryHit = (hit: MemorySearchHit): void => {
    if (isDocDirty && (hit.scopeId !== selectedScopeId || hit.docId !== selectedDocId)) {
      setTab('scopes');
      setPendingSwitch({ kind: 'jump', hit });
      return;
    }
    executeJumpToMemoryHit(hit);
  };

  const scopes = overview?.scopes ?? [];
  const jobs = overview?.jobs ?? [];
  const recentThreads = overview?.recentThreads ?? [];
  const groupedDocs = scopeDetail ? groupDocsByTier(scopeDetail.docs) : [];

  const statusTone: Tone = offline ? 'danger' : errorText ? 'warning' : loading ? 'neutral' : 'success';
  const statusText = offline
    ? 'Daemon offline'
    : errorText
      ? 'Daemon error'
      : loading
        ? 'Connecting'
        : `${scopes.length} ${scopes.length === 1 ? 'scope' : 'scopes'} · Online`;

  const tabItems: ReadonlyArray<TabItem<MemoryTab>> = [
    { id: 'scopes', label: 'Scopes', count: overview ? scopes.length : undefined },
    { id: 'search', label: 'Search' },
    { id: 'add', label: 'Add Fact' },
    { id: 'jobs', label: 'Jobs', count: overview ? jobs.length : undefined },
  ];

  return (
    <Dialog
      title="Memory"
      subtitle={statusText}
      size="lg"
      onClose={onClose}
      headerEnd={<Dot tone={statusTone} />}
    >
      {offline ? (
        <EmptyState
          title="Memory daemon offline"
          description="The Memory plugin daemon is unreachable (503). Start it to browse scopes, search history, and save facts."
          action={(
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                setLoading(true);
                void loadOverview(true);
              }}
            >
              Retry
            </Button>
          )}
        />
      ) : errorText && !overview ? (
        <EmptyState
          title="Unable to load Memory"
          description={errorText}
        />
      ) : (
        <div class="sl-memory-layout">
          <Tabs value={tab} items={tabItems} onChange={setTab} />
          <div class="sl-memory-pane sl-scroll">

          {tab === 'scopes' ? (
            <Split>
              <ScrollArea>
                <Section title="Scopes">
                  {scopes.length === 0 ? (
                    <EmptyState
                      title={loading ? 'Loading scopes' : 'No scopes yet'}
                      description={loading ? undefined : 'Save a fact or run indexing to create memory scopes.'}
                    />
                  ) : (
                    scopes.map((scope) => (
                      <Row
                        key={scope.scopeId}
                        label={scope.title || scope.scopeId}
                        description={scope.cwd || undefined}
                        active={scope.scopeId === selectedScopeId}
                        onClick={() => requestSelectScope(scope.scopeId)}
                        trailing={<Badge tone="neutral">{scope.docCount}</Badge>}
                      />
                    ))
                  )}
                </Section>
              </ScrollArea>

              <Stack>
                {pendingSwitch && isDocDirty ? (
                  <Card>
                    <Row
                      label="Unsaved changes — Discard?"
                      description={
                        pendingSwitch.kind === 'doc'
                          ? `Switch to ${pendingSwitch.doc.title || pendingSwitch.doc.relPath}`
                          : pendingSwitch.kind === 'scope'
                            ? `Switch to scope ${pendingSwitch.scopeId}`
                            : `Open ${pendingSwitch.hit.title || pendingSwitch.hit.relPath}`
                      }
                      trailing={(
                        <>
                          <Button size="sm" variant="ghost" onClick={() => setPendingSwitch(null)}>
                            Keep editing
                          </Button>
                          <Button size="sm" variant="danger" onClick={confirmDiscardAndSwitch}>
                            Discard
                          </Button>
                        </>
                      )}
                    />
                  </Card>
                ) : null}

                {!selectedScopeId ? (
                  <EmptyState title="Select a scope" description="Choose a scope on the left to view and edit its documents." />
                ) : (
                  <>
                    <Card>
                      <Row
                        label={scopeDetail?.meta.title || overview?.scopes.find((s) => s.scopeId === selectedScopeId)?.title || selectedScopeId}
                        description={scopeDetail?.meta.cwd || undefined}
                        trailing={(
                          <>
                            <Button
                              size="sm"
                              disabled={jobBusy !== null}
                              onClick={() => void triggerJob('dream_now', selectedScopeId)}
                            >
                              {jobBusy === 'dream_now' ? 'Queuing' : 'Run Dream'}
                            </Button>
                            <Button
                              size="sm"
                              disabled={jobBusy !== null}
                              onClick={() => void triggerJob('reindex_all')}
                            >
                              {jobBusy === 'reindex_all' ? 'Indexing' : 'Reindex'}
                            </Button>
                          </>
                        )}
                      />
                      {jobNotice ? <Badge tone={jobNotice.tone}>{jobNotice.text}</Badge> : null}
                    </Card>

                    {scopeLoading ? (
                      <EmptyState title="Loading documents" />
                    ) : groupedDocs.length === 0 ? (
                      <EmptyState title="No documents in scope" />
                    ) : (
                      groupedDocs.map((group) => (
                        <Section key={group.tier} title={TIER_LABELS[group.tier]}>
                          {group.docs.map((doc) => (
                            <Row
                              key={doc.docId}
                              label={doc.title || doc.relPath}
                              description={doc.relPath}
                              active={doc.docId === selectedDocId}
                              onClick={() => requestSelectDoc(doc)}
                              trailing={doc.tier === 'archive'
                                ? <Badge tone="neutral">Read-only</Badge>
                                : doc.docType
                                  ? <Badge tone={docTypeTone(doc.docType)}>{doc.docType}</Badge>
                                  : null}
                            />
                          ))}
                        </Section>
                      ))
                    )}

                    {activeDoc ? (
                      <>
                        <Divider />
                        <Card>
                          <Stack>
                            <Row
                              label={activeDoc.title || activeDoc.relPath}
                              description={activeDoc.relPath}
                              trailing={(
                                <>
                                  <Badge tone="neutral">{activeDoc.tier}</Badge>
                                  {activeDoc.docType ? (
                                    <Badge tone={docTypeTone(activeDoc.docType)}>{activeDoc.docType}</Badge>
                                  ) : null}
                                  {activeDoc.truncated ? <Badge tone="warning">Truncated</Badge> : null}
                                  {isArchiveDoc ? <Badge tone="neutral">Read-only</Badge> : null}
                                  {isMemoryDoc ? <Badge tone="accent">Protected</Badge> : null}
                                </>
                              )}
                            />
                            <TextArea
                              value={draftContent}
                              onInput={setDraftContent}
                              rows={10}
                              mono
                              readOnly={isArchiveDoc}
                              placeholder="# Memory"
                            />
                            <InlineActions>
                              {docNotice ? <Badge tone={docNotice.tone}>{docNotice.text}</Badge> : null}
                              {!isArchiveDoc ? (
                                <Button
                                  variant="primary"
                                  size="sm"
                                  disabled={!isDocDirty || docBusy !== null || (isMemoryDoc && !draftContent.trim())}
                                  onClick={() => void handleSaveDoc()}
                                >
                                  {docBusy === 'save' ? 'Saving' : 'Save'}
                                </Button>
                              ) : null}
                              {!isArchiveDoc && !isMemoryDoc ? (
                                <>
                                  {confirmDeleteDocId === activeDoc.docId ? (
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      disabled={docBusy !== null}
                                      onClick={() => setConfirmDeleteDocId(null)}
                                    >
                                      Cancel
                                    </Button>
                                  ) : null}
                                  <Button
                                    variant="danger"
                                    size="sm"
                                    disabled={docBusy !== null}
                                    onClick={() => void handleDeleteDoc()}
                                  >
                                    {docBusy === 'delete'
                                      ? 'Deleting'
                                      : confirmDeleteDocId === activeDoc.docId
                                        ? 'Confirm Delete'
                                        : 'Delete'}
                                  </Button>
                                </>
                              ) : null}
                            </InlineActions>
                          </Stack>
                        </Card>
                      </>
                    ) : null}
                  </>
                )}
              </Stack>
            </Split>
          ) : null}

          {tab === 'search' ? (
            <Stack>
              <Input
                type="search"
                value={searchQuery}
                onInput={setSearchQuery}
                placeholder="Search memory documents and past chats..."
                autoFocus
                ariaLabel="Search memory"
              />
              {!searchQuery.trim() ? (
                <EmptyState
                  title="Search memory & chats"
                  description="Type a query to search across memory documents and past conversations."
                />
              ) : searchLoading ? (
                <EmptyState title="Searching" />
              ) : searchError ? (
                <EmptyState title="Search failed" description={searchError} />
              ) : searchResult &&
                searchResult.memoryHits.length === 0 &&
                searchResult.chatHits.length === 0 ? (
                <EmptyState title="No matches found" description={`No results for "${searchResult.query}".`} />
              ) : searchResult ? (
                <Stack>
                  <Section title={`Memory Hits (${searchResult.memoryHits.length})`}>
                    {searchResult.memoryHits.length === 0 ? (
                      <EmptyState title="No memory document matches" />
                    ) : (
                      searchResult.memoryHits.map((hit) => (
                        <Row
                          key={`${hit.scopeId}:${hit.docId}`}
                          label={hit.title || hit.relPath}
                          description={hit.snippet ? `${hit.scopeId} · ${hit.snippet}` : `${hit.scopeId} · ${hit.relPath}`}
                          onClick={() => jumpToMemoryHit(hit)}
                          trailing={(
                            <Badge tone={docTypeTone(hit.docType)}>
                              {hit.docType ?? hit.tier}
                            </Badge>
                          )}
                        />
                      ))
                    )}
                  </Section>
                  <Section title={`Past Chats (${searchResult.chatHits.length})`}>
                    {searchResult.chatHits.length === 0 ? (
                      <EmptyState title="No matching past chats" />
                    ) : (
                      searchResult.chatHits.map((hit: MemoryChatHit) => (
                        <Row
                          key={hit.conversationId}
                          label={hit.title || hit.conversationId}
                          description={hit.workspace ? `${hit.workspace} · ${hit.snippet}` : hit.snippet}
                          trailing={hit.lastModifiedTime
                            ? <MetaText>{formatShortTime(hit.lastModifiedTime)}</MetaText>
                            : null}
                        />
                      ))
                    )}
                  </Section>
                </Stack>
              ) : null}
            </Stack>
          ) : null}

          {tab === 'add' ? (
            <form onSubmit={(event) => void handleSaveFact(event)}>
              <Card>
                <Stack>
                  <Section title="Scope">
                    <Input
                      value={factScope}
                      onInput={setFactScope}
                      placeholder="Scope ID or workspace path"
                      ariaLabel="Scope"
                    />
                    {scopes.length > 0 ? (
                      <InlineActions>
                        {scopes.slice(0, 6).map((scope) => (
                          <Button
                            key={scope.scopeId}
                            size="sm"
                            variant={factScope === scope.scopeId ? 'primary' : 'ghost'}
                            onClick={() => setFactScope(scope.scopeId)}
                          >
                            {scope.title || scope.scopeId}
                          </Button>
                        ))}
                      </InlineActions>
                    ) : null}
                  </Section>

                  <Row
                    label="Type"
                    trailing={(
                      <Segmented
                        value={factType}
                        options={MEMORY_TYPE_OPTIONS}
                        onChange={setFactType}
                      />
                    )}
                  />

                  <Section title="Title">
                    <Input
                      value={factTitle}
                      onInput={setFactTitle}
                      placeholder="Short title (optional)"
                      ariaLabel="Fact title"
                    />
                  </Section>

                  <Section title="Fact">
                    <TextArea
                      value={factBody}
                      onInput={setFactBody}
                      rows={4}
                      placeholder="Write a durable fact (minimum 3 characters)..."
                    />
                  </Section>

                  <Section title="Why">
                    <Input
                      value={factWhy}
                      onInput={setFactWhy}
                      placeholder="Context or reason (optional)"
                      ariaLabel="Fact reason"
                    />
                  </Section>

                  <InlineActions>
                    {factNotice ? <Badge tone={factNotice.tone}>{factNotice.text}</Badge> : null}
                    <Button
                      type="submit"
                      variant="primary"
                      disabled={!factScope.trim() || factBody.trim().length < 3 || factSaving}
                    >
                      {factSaving ? 'Saving' : 'Save Fact'}
                    </Button>
                  </InlineActions>
                </Stack>
              </Card>
            </form>
          ) : null}

          {tab === 'jobs' ? (
            <Stack>
              <Section
                title="Jobs"
                action={(
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={jobBusy !== null}
                    onClick={() => void triggerJob('extract_recent')}
                  >
                    {jobBusy === 'extract_recent' ? 'Queuing' : 'Extract Recent'}
                  </Button>
                )}
              >
                {jobNotice ? <Badge tone={jobNotice.tone}>{jobNotice.text}</Badge> : null}
                {jobs.length === 0 ? (
                  <EmptyState title="No recent jobs" />
                ) : (
                  jobs.map((job: MemoryJobSummary) => {
                    const updated = formatShortTime(job.updatedAt);
                    return (
                      <Row
                        key={job.jobKey}
                        label={job.kind}
                        description={job.lastError
                          ? `${job.jobKey} · ${job.lastError}`
                          : `${job.jobKey}${updated ? ` · ${updated}` : ''}`}
                        trailing={<Badge tone={jobStatusTone(job.status)}>{job.status}</Badge>}
                      />
                    );
                  })
                )}
              </Section>

              <Divider />

              <Section title="Recent Extracted Threads">
                {recentThreads.length === 0 ? (
                  <EmptyState title="No extracted threads yet" />
                ) : (
                  recentThreads.map((thread: MemoryThreadSummary) => {
                    const processed = formatShortTime(thread.processedAt);
                    return (
                      <Row
                        key={thread.conversationId}
                        label={thread.rolloutSlug || thread.conversationId}
                        description={`${thread.scopeId}${processed ? ` · ${processed}` : ''}`}
                        trailing={thread.status
                          ? <Badge tone={jobStatusTone(thread.status)}>{thread.status}</Badge>
                          : null}
                      />
                    );
                  })
                )}
              </Section>
            </Stack>
          ) : null}
          </div>
        </div>
      )}
    </Dialog>
  );
}
