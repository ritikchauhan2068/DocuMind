import React, { useCallback, useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  Coins,
  Cpu,
  Database,
  HardDrive,
  RefreshCw,
  Server,
  Zap,
} from 'lucide-react';
import clsx from 'clsx';
import { api } from '../../services/api';
import type { ResourceAnalyticsResponse } from '../../types/documents';
import { formatDateTime, formatDuration, formatNodeName } from '../../utils/format';

type RangeKey = 'last_execution' | '24h' | '7d' | '30d' | 'custom';

export const ResourceIntelligencePage: React.FC = () => {
  const [range, setRange] = useState<RangeKey>('7d');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [data, setData] = useState<ResourceAnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.resourceAnalytics(
        range,
        range === 'custom' && startDate ? startDate : undefined,
        range === 'custom' && endDate ? endDate : undefined,
      );
      setData(res);
    } finally {
      setLoading(false);
    }
  }, [range, startDate, endDate]);

  useEffect(() => {
    void load();
  }, [load]);

  const s = data?.summary;
  const sys = data?.current_system;

  return (
    <div className="h-full overflow-y-auto p-5 lg:p-6 space-y-6">
      {/* Header & Range Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-text">Resource Intelligence</h1>
          <p className="text-xs text-text-muted mt-0.5">
            Real token accounting, psutil RAM/CPU telemetry, API request counts, latency percentiles, and cost estimates.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-md border border-border bg-surface p-0.5 text-[11px]">
            {(
              [
                ['last_execution', 'Last Run'],
                ['24h', '24h'],
                ['7d', '7d'],
                ['30d', '30d'],
                ['custom', 'Custom'],
              ] as Array<[RangeKey, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                onClick={() => setRange(key)}
                className={clsx(
                  'px-2.5 py-1 rounded transition-colors',
                  range === key ? 'bg-accent-dim text-accent font-medium' : 'text-text-muted hover:text-text',
                )}
              >
                {label}
              </button>
            ))}
          </div>

          {range === 'custom' && (
            <div className="flex items-center gap-1.5 text-xs">
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="rounded border border-border bg-surface px-2 py-1 text-text"
              />
              <span className="text-text-muted">to</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="rounded border border-border bg-surface px-2 py-1 text-text"
              />
            </div>
          )}

          <button
            onClick={() => void load()}
            className="p-1.5 rounded-md border border-border bg-surface text-text-muted hover:text-text"
            title="Refresh metrics"
          >
            <RefreshCw className={clsx('w-3.5 h-3.5', loading && 'animate-spin')} />
          </button>
        </div>
      </div>

      {/* 10 Core KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <KpiCard
          label="Total LLM Tokens"
          value={s ? s.total_llm_tokens.toLocaleString() : '—'}
          sub={`${data?.execution_count ?? 0} execution(s)`}
          icon={Zap}
        />
        <KpiCard
          label="Input / Output"
          value={s ? `${s.llm_input_tokens.toLocaleString()} / ${s.llm_output_tokens.toLocaleString()}` : '—'}
          sub="LLM prompt vs completion"
          icon={Activity}
        />
        <KpiCard
          label="Embedding Usage"
          value={s ? s.total_embedding_tokens.toLocaleString() : '—'}
          sub={
            s
              ? `${s.query_embedding_tokens} query · ${s.indexing_embedding_tokens} index${s.embedding_tokens_estimated ? ' (est.)' : ''}`
              : '—'
          }
          icon={Database}
        />
        <KpiCard
          label="Total Latency"
          value={formatDuration(s?.total_latency_ms)}
          sub={s?.p95_latency_ms != null ? `P95: ${formatDuration(s.p95_latency_ms)}` : 'Cumulative'}
          icon={Activity}
        />
        <KpiCard
          label="Average Latency"
          value={formatDuration(s?.avg_latency_ms)}
          sub={s?.p50_latency_ms != null ? `P50: ${formatDuration(s.p50_latency_ms)}` : 'Per execution'}
          icon={Activity}
        />
        <KpiCard
          label="Peak RAM (Process)"
          value={s?.peak_ram_mb != null ? `${s.peak_ram_mb} MB` : '—'}
          sub="Max RSS during runs"
          icon={HardDrive}
        />
        <KpiCard
          label="Current RAM"
          value={sys ? `${sys.process_rss_mb} MB` : '—'}
          sub={sys ? `System: ${sys.system_ram_percent}% used` : 'psutil'}
          icon={Server}
        />
        <KpiCard
          label="CPU Utilization"
          value={sys ? `${sys.process_cpu_percent}%` : '—'}
          sub={sys ? `System CPU: ${sys.system_cpu_percent}%` : 'psutil'}
          icon={Cpu}
        />
        <KpiCard
          label="API Requests"
          value={s ? s.api_requests : '—'}
          sub={s ? `${s.failed_requests} failed · ${s.retry_requests} retries` : '—'}
          icon={Server}
        />
        <KpiCard
          label="Estimated API Cost"
          value={
            s?.estimated_cost_usd != null
              ? `$${s.estimated_cost_usd.toFixed(5)}`
              : 'Unknown'
          }
          sub={s?.cost_status === 'estimated' ? 'Estimated from rates' : 'Pricing unavailable'}
          icon={Coins}
        />
      </div>

      {/* Charts */}
      {!data || data.timeseries.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border-strong bg-surface/50 p-10 text-center text-xs text-text-muted">
          No execution resource samples recorded in this time window yet. Run a query in Chat to populate live token, latency, RAM, and CPU time-series charts.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <ChartCard title="Token Usage Over Time (LLM vs Embedding)">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.timeseries}>
                <CartesianGrid strokeDasharray="3 3" stroke="#202938" />
                <XAxis dataKey="execution_id" hide />
                <YAxis stroke="#8793A3" fontSize={11} />
                <Tooltip contentStyle={tooltipStyle} />
                <Area type="monotone" dataKey="llm_tokens" name="LLM Tokens" stroke="#5EEAD4" fill="#5EEAD4" fillOpacity={0.18} />
                <Area type="monotone" dataKey="embedding_tokens" name="Embedding Tokens" stroke="#4ADE80" fill="#4ADE80" fillOpacity={0.15} />
              </AreaChart>
            </ResponsiveContainer>
          </ChartCard>

          <ChartCard title="End-to-End Latency Over Time (ms)">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data.timeseries}>
                <CartesianGrid strokeDasharray="3 3" stroke="#202938" />
                <XAxis dataKey="execution_id" hide />
                <YAxis stroke="#8793A3" fontSize={11} />
                <Tooltip contentStyle={tooltipStyle} />
                <Line type="monotone" dataKey="latency_ms" name="Latency (ms)" stroke="#5EEAD4" strokeWidth={2} dot={{ r: 3 }} />
              </LineChart>
            </ResponsiveContainer>
          </ChartCard>

          <ChartCard title="Process Peak RAM Over Time (MB)">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.timeseries}>
                <CartesianGrid strokeDasharray="3 3" stroke="#202938" />
                <XAxis dataKey="execution_id" hide />
                <YAxis stroke="#8793A3" fontSize={11} />
                <Tooltip contentStyle={tooltipStyle} />
                <Area type="monotone" dataKey="peak_ram_mb" name="Peak RAM (MB)" stroke="#FBBF24" fill="#FBBF24" fillOpacity={0.15} />
              </AreaChart>
            </ResponsiveContainer>
          </ChartCard>

          <ChartCard title="CPU Utilization Over Time (%)">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data.timeseries}>
                <CartesianGrid strokeDasharray="3 3" stroke="#202938" />
                <XAxis dataKey="execution_id" hide />
                <YAxis stroke="#8793A3" fontSize={11} />
                <Tooltip contentStyle={tooltipStyle} />
                <Line type="monotone" dataKey="process_cpu_percent" name="Process CPU %" stroke="#5EEAD4" strokeWidth={2} />
                <Line type="monotone" dataKey="system_cpu_percent" name="System CPU %" stroke="#8793A3" strokeWidth={1.5} />
              </LineChart>
            </ResponsiveContainer>
          </ChartCard>

          <ChartCard title="Resource Usage by Workflow Node (Latency ms)">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.by_node.slice(0, 8)}>
                <CartesianGrid strokeDasharray="3 3" stroke="#202938" />
                <XAxis
                  dataKey="node"
                  stroke="#8793A3"
                  fontSize={10}
                  tickFormatter={(v) => formatNodeName(String(v)).slice(0, 12)}
                />
                <YAxis stroke="#8793A3" fontSize={11} />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar dataKey="total_latency_ms" name="Total Latency (ms)" fill="#5EEAD4" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>

          <ChartCard title="Model-Wise Token Consumption">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.by_model}>
                <CartesianGrid strokeDasharray="3 3" stroke="#202938" />
                <XAxis dataKey="model" stroke="#8793A3" fontSize={11} />
                <YAxis stroke="#8793A3" fontSize={11} />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar dataKey="input_tokens" name="Input Tokens" stackId="a" fill="#5EEAD4" />
                <Bar dataKey="output_tokens" name="Output Tokens" stackId="a" fill="#4ADE80" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>
        </div>
      )}

      {/* Document Indexing Resource Table */}
      {data && data.recent_indexing.length > 0 && (
        <div className="rounded-xl border border-border bg-surface overflow-hidden">
          <div className="px-4 py-3 border-b border-border text-xs font-mono uppercase tracking-wider text-text-muted">
            Document Indexing Resource Telemetry ({data.recent_indexing.length})
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-surface-2 border-b border-border text-[10px] font-mono uppercase text-text-muted">
                <tr>
                  <th className="py-2 px-4">Document</th>
                  <th className="py-2 px-3">Chunks</th>
                  <th className="py-2 px-3">Embedding Model</th>
                  <th className="py-2 px-3">Tokens</th>
                  <th className="py-2 px-3">RAM Delta</th>
                  <th className="py-2 px-3">Duration</th>
                  <th className="py-2 px-4">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border font-mono">
                {data.recent_indexing.map((idx, i) => (
                  <tr key={i} className="hover:bg-surface-2/50">
                    <td className="py-2 px-4 font-sans text-text truncate max-w-[220px]">{idx.filename}</td>
                    <td className="py-2 px-3 text-text">{idx.chunks}</td>
                    <td className="py-2 px-3 text-text-muted">{idx.embedding_model}</td>
                    <td className="py-2 px-3 text-text">
                      {idx.embedding_tokens}
                      {idx.embedding_tokens_estimated ? ' (est.)' : ''}
                    </td>
                    <td className="py-2 px-3 text-text">{idx.memory_delta_mb >= 0 ? `+${idx.memory_delta_mb}` : idx.memory_delta_mb} MB</td>
                    <td className="py-2 px-3 text-text">{formatDuration(idx.total_latency_ms)}</td>
                    <td className="py-2 px-4 font-sans text-text-muted">{formatDateTime(idx.timestamp)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

const tooltipStyle = {
  backgroundColor: '#10141A',
  border: '1px solid #202938',
  borderRadius: 6,
  fontSize: 12,
};

const KpiCard: React.FC<{
  label: string;
  value: string | number;
  sub: string;
  icon: React.ComponentType<{ className?: string }>;
}> = ({ label, value, sub, icon: Icon }) => (
  <div className="rounded-xl border border-border bg-surface p-3.5">
    <div className="flex items-center justify-between text-text-muted">
      <span className="text-[11px] font-medium truncate">{label}</span>
      <Icon className="w-3.5 h-3.5 text-accent shrink-0" />
    </div>
    <div className="text-base font-mono font-semibold text-text mt-1.5 truncate">{value}</div>
    <div className="text-[10px] text-text-muted mt-0.5 truncate">{sub}</div>
  </div>
);

const ChartCard: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <div className="rounded-xl border border-border bg-surface p-4">
    <div className="text-xs font-semibold text-text mb-3">{title}</div>
    <div className="h-52 w-full">{children}</div>
  </div>
);
