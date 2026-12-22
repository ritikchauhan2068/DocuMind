import React, { useMemo } from 'react';
import {
  Background,
  BackgroundVariant,
  Controls,
  MarkerType,
  MiniMap,
  ReactFlow,
  type Edge,
  type Node,
} from '@xyflow/react';
import type { ExecutionEvent } from '../../types/execution';
import type { ActiveEdge, NodeRuntimeState, WorkflowDefinition } from '../../types/workflow';
import { WorkflowNodeComponent, type WorkflowNodeData } from './WorkflowNode';
import { getNodePosition } from './workflowLayout';

interface WorkflowCanvasProps {
  definition: WorkflowDefinition | null;
  nodeStates: Record<string, NodeRuntimeState>;
  activeEdges: ActiveEdge[];
  events?: ExecutionEvent[];
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string) => void;
  showMiniMap?: boolean;
  compact?: boolean;
  highlightedNodeId?: string | null;
}

const nodeTypes = {
  workflowNode: WorkflowNodeComponent,
};

export const WorkflowCanvas: React.FC<WorkflowCanvasProps> = ({
  definition,
  nodeStates,
  activeEdges,
  selectedNodeId,
  onSelectNode,
  showMiniMap = true,
  compact = false,
  highlightedNodeId = null,
}) => {
  const nodes = useMemo<Node<WorkflowNodeData>[]>(() => {
    if (!definition) return [];
    return definition.nodes.map((def, idx) => {
      const runtime = nodeStates[def.id];
      const isHighlighted = highlightedNodeId ? def.id === highlightedNodeId : false;
      return {
        id: def.id,
        type: 'workflowNode',
        position: getNodePosition(def.id, idx),
        draggable: false,
        data: {
          id: def.id,
          label: def.label,
          category: def.category,
          description: def.description,
          runtime,
          selectedNode: selectedNodeId === def.id || isHighlighted,
          dimmed: Boolean(highlightedNodeId && def.id !== highlightedNodeId),
        },
      };
    });
  }, [definition, nodeStates, selectedNodeId, highlightedNodeId]);

  const edges = useMemo<Edge[]>(() => {
    if (!definition) return [];
    const activeMap = new Map<string, ActiveEdge>();
    for (const ae of activeEdges) {
      activeMap.set(`${ae.source}->${ae.target}`, ae);
    }

    const lastActiveEdge = activeEdges[activeEdges.length - 1];
    const lastKey = lastActiveEdge ? `${lastActiveEdge.source}->${lastActiveEdge.target}` : null;

    return definition.edges.map((e) => {
      const key = `${e.source}->${e.target}`;
      const hit = activeMap.get(key);
      const isCurrentlyActive = key === lastKey && nodeStates[e.target]?.status === 'RUNNING';
      const srcStatus = nodeStates[e.source]?.status;
      const isTraversed = Boolean(hit);
      const isWarningEdge =
        hit &&
        (e.label === 'IRRELEVANT' ||
          e.label === 'RETRY' ||
          e.label === 'UNSUPPORTED' ||
          e.label === 'PARTIALLY SUPPORTED' ||
          e.label === 'INSUFFICIENT' ||
          e.label === 'NO EVIDENCE');

      const stroke = isCurrentlyActive
        ? '#5EEAD4'
        : isWarningEdge
          ? '#FBBF24'
          : isTraversed
            ? '#4ADE80'
            : srcStatus === 'FAILED'
              ? '#F87171'
              : '#2A3447';

      const displayLabel = e.label || undefined;

      return {
        id: e.id,
        source: e.source,
        target: e.target,
        type: 'smoothstep',
        animated: isCurrentlyActive || (isTraversed && e.label === 'RETRY'),
        label: displayLabel,
        labelStyle: {
          fill: isCurrentlyActive
            ? 'var(--dm-accent)'
            : isWarningEdge
              ? 'var(--dm-warning)'
              : isTraversed
                ? 'var(--dm-success)'
                : 'var(--dm-text-muted)',
          fontSize: 9,
          fontFamily: 'JetBrains Mono, monospace',
          fontWeight: 600,
        },
        labelBgStyle: {
          fill: 'var(--dm-surface)',
          fillOpacity: 0.94,
          stroke: isTraversed ? stroke : 'var(--dm-border)',
          strokeWidth: 0.75,
        },
        labelBgPadding: [5, 2] as [number, number],
        labelBgBorderRadius: 4,
        style: {
          stroke,
          strokeWidth: isCurrentlyActive ? 2.4 : isTraversed ? 2 : 1.25,
          opacity: isTraversed || !Object.keys(nodeStates).length ? 1 : 0.45,
        },
        markerEnd: {
          type: MarkerType.ArrowClosed,
          color: stroke,
          width: 14,
          height: 14,
        },
      };
    });
  }, [definition, activeEdges, nodeStates]);

  if (!definition) {
    return (
      <div className="h-full w-full flex items-center justify-center bg-bg text-xs text-text-muted font-mono">
        Loading workflow graph definition...
      </div>
    );
  }

  return (
    <div className="h-full w-full bg-bg relative">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodeClick={(_, node) => onSelectNode(node.id)}
        fitView
        fitViewOptions={{ padding: compact ? 0.08 : 0.1 }}
        minZoom={0.2}
        maxZoom={1.75}
        proOptions={{ hideAttribution: true }}
        nodesConnectable={false}
        elementsSelectable={true}
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={22}
          size={1}
          color="var(--dm-border)"
        />
        <Controls showInteractive={false} />
        {showMiniMap && (
          <MiniMap
            zoomable
            pannable
            nodeStrokeWidth={2}
            nodeColor={(n) => {
              const st = (n.data as WorkflowNodeData)?.runtime?.status;
              if (st === 'RUNNING') return '#5EEAD4';
              if (st === 'COMPLETED') return '#4ADE80';
              if (st === 'WARNING') return '#FBBF24';
              if (st === 'FAILED') return '#F87171';
              if (st === 'SKIPPED') return '#202938';
              return '#334155';
            }}
            maskColor="rgba(11, 13, 16, 0.72)"
          />
        )}
      </ReactFlow>

      {/* Legend */}
      <div
        className={
          compact
            ? 'absolute top-2.5 right-3 hidden sm:flex items-center gap-3 px-2.5 py-1 rounded-md bg-surface/90 border border-border text-[10px] font-mono text-text-muted pointer-events-none'
            : 'absolute bottom-3 left-14 hidden sm:flex items-center gap-3 px-2.5 py-1.5 rounded-md bg-surface/90 border border-border text-[10px] font-mono text-text-muted pointer-events-none'
        }
      >
        <span className="flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-text-muted/50" /> Idle
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-accent" /> Running
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-success" /> Completed
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-warning" /> Retry / Warn
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-error" /> Failed
        </span>
      </div>
    </div>
  );
};
