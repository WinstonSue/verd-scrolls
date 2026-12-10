import {
  ArchitectureKind,
  createArchitecturePlugin,
  type ArchitectureLayerData,
} from '@w-sue/board-architecture';
import { createDrawPlugin } from '@w-sue/board-draw';
import { createUmlPlugin, umlRoot } from '@w-sue/board-uml';
import {
  createWorkflowPlugin,
  defaultWorkflowPort,
  WorkflowKind,
  type WorkflowStartData,
} from '@w-sue/board-workflow';
import { serializeUmlToMermaid } from './uml.js';

import {
  createArchitectureLayerCell,
  createArchitectureModuleCell,
} from '@w-sue/board-architecture';
import {
  createCellRegistry,
  createFrameCell,
  isEdgeCell,
  isFrameCell,
  isNodeCell,
  validateCellStore,
  type Cell,
  type FrameSnapshot,
  type NodeCell,
  type Point,
} from '@w-sue/board-core';
import {
  createWorkflowStartCell,
  createWorkflowTaskCell,
} from '@w-sue/board-workflow';
import type { Flowchart } from './parser/flowchart.js';
import type { AuthoredStyle } from './interfaces';
import {
  authoredAppearance,
  authoredEdgeAppearance,
  authoredText,
} from './authored-style';

export const MERMAID_LOSSY_FIELDS = [
  'style',
  'richText',
  'viewport',
  'theme',
] as const;
const DEFAULT_LAYER_ID = 'default';
const DEFAULT_LAYER_LABEL = 'Default';

type NodeShape = 'box' | 'decision' | 'store' | 'stadium';

interface ParsedNode {
  explicit?: boolean;
  authoredStyle?: AuthoredStyle;
  id: string;
  label: string;
  shape: NodeShape;
  layerId: string;
}

interface ParsedLayer {
  authoredStyle?: AuthoredStyle;
  id: string;
  label: string;
}

interface ParsedEdge {
  strokeStyle?: 'solid' | 'dashed';
  authoredStyle?: AuthoredStyle;
  source: string;
  target: string;
  label?: string;
}

export interface FlowchartModel {
  layers: ParsedLayer[];
  nodes: ParsedNode[];
  edges: ParsedEdge[];
  positions: Record<string, { x: number; y: number }>;
  meta: VerdMeta;
  edgeMeta: Array<{
    relation?: 'dependency' | 'flow';
    source: string;
    target: string;
    key?: string;
    sourcePort?: string;
    targetPort?: string;
  }>;
}

interface VerdMeta {
  layerBounds?: Record<
    string,
    { x: number; y: number; width: number; height: number }
  >;
  frameId?: string;
  cellIds?: Record<string, string>;
  graphs?: {
    start: string;
    members: string[];
    mode: 'dag' | 'process';
    origin: [number, number];
  }[];
  positions?: Record<string, { x: number; y: number }>;
  edges?: Array<{
    relation?: 'dependency' | 'flow';
    source: string;
    target: string;
    key?: string;
    sourcePort?: string;
    targetPort?: string;
  }>;
}

const unquote = (value: string) => {
  const text = value.trim();
  if (
    (text.startsWith('"') && text.endsWith('"')) ||
    (text.startsWith("'") && text.endsWith("'"))
  ) {
    try {
      return JSON.parse(text) as string;
    } catch {
      return text.slice(1, -1).replace(/\\"/g, '"');
    }
  }
  return text;
};

const quote = (value: string) =>
  `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

const parseNodeToken = (
  token: string,
): { id: string; label?: string; shape?: NodeShape } | undefined => {
  const match = token.trim().match(/^([A-Za-z_][\w-]*)(.*)$/);
  if (!match) {
    return undefined;
  }
  const id = match[1];
  const rest = match[2].trim();
  if (!rest) {
    return { id };
  }
  if (rest.startsWith('[(') && rest.endsWith(')]')) {
    return { id, label: unquote(rest.slice(2, -2)), shape: 'store' };
  }
  if (rest.startsWith('([') && rest.endsWith('])')) {
    return { id, label: unquote(rest.slice(2, -2)), shape: 'stadium' };
  }
  if (rest.startsWith('{') && rest.endsWith('}')) {
    return { id, label: unquote(rest.slice(1, -1)), shape: 'decision' };
  }
  if (rest.startsWith('[') && rest.endsWith(']')) {
    return { id, label: unquote(rest.slice(1, -1)), shape: 'box' };
  }
  if (rest.startsWith('(') && rest.endsWith(')')) {
    return { id, label: unquote(rest.slice(1, -1)), shape: 'stadium' };
  }
  return { id };
};

const rememberNode = (
  model: FlowchartModel,
  token: string | undefined,
  layerId: string,
) => {
  if (!token) {
    return;
  }
  const parsed = parseNodeToken(token);
  if (!parsed) {
    return;
  }
  const existing = model.nodes.find((node) => node.id === parsed.id);
  if (existing) {
    if (parsed.label !== undefined || parsed.shape) existing.explicit = true;
    if (parsed.label !== undefined) {
      existing.label = parsed.label;
    }
    if (parsed.shape) {
      existing.shape = parsed.shape;
    }
    return;
  }
  model.nodes.push({
    explicit: parsed.label !== undefined || !!parsed.shape,
    id: parsed.id,
    label: parsed.label ?? parsed.id,
    shape: parsed.shape ?? 'box',
    layerId,
  });
};

export const parseFlowchart = (definition: string): FlowchartModel => {
  const model: FlowchartModel = {
    layers: [],
    nodes: [],
    edges: [],
    positions: {},
    edgeMeta: [],
    meta: {},
  };
  const layerStack: string[] = [];
  definition.split(/\r?\n/).forEach((raw) => {
    const line = raw.trim();
    if (!line || line.startsWith('flowchart') || line.startsWith('graph ')) {
      return;
    }
    if (line.startsWith('%% verd:')) {
      const meta = JSON.parse(line.slice('%% verd:'.length)) as VerdMeta;
      Object.entries(meta.positions ?? {}).forEach(([id, point]) => {
        model.positions[id] = { x: point.x, y: point.y };
      });
      model.edgeMeta.push(...(meta.edges ?? []));
      model.meta = { ...model.meta, ...meta };
      return;
    }
    if (line.startsWith('%%')) {
      return;
    }
    if (line.startsWith('subgraph')) {
      const match = line.match(/^subgraph\s+([A-Za-z_][\w-]*)(?:\s*\[(.*)\])?/);
      const id = match?.[1] ?? `layer-${model.layers.length + 1}`;
      const label = match?.[2] ? unquote(match[2]) : id;
      model.layers.push({ id, label });
      layerStack.push(id);
      return;
    }
    if (line === 'end') {
      layerStack.pop();
      return;
    }
    const layerId = layerStack[layerStack.length - 1] ?? DEFAULT_LAYER_ID;
    const arrow = line.match(/^(.*?)\s*(-->|-\.->)(?:\|([^|]*)\|)?\s*(.*)$/);
    if (arrow) {
      const source = arrow[1].trim();
      const target = arrow[4].trim();
      rememberNode(model, source, layerId);
      rememberNode(model, target, layerId);
      const sourceId = parseNodeToken(source)?.id;
      const targetId = parseNodeToken(target)?.id;
      if (sourceId && targetId) {
        model.edges.push({
          strokeStyle: arrow[2] === '-.->' ? 'dashed' : 'solid',
          source: sourceId,
          target: targetId,
          ...(arrow[3] ? { label: unquote(arrow[3]) } : {}),
        });
      }
      return;
    }
    line
      .split(/\s+&\s+/)
      .forEach((token) => rememberNode(model, token, layerId));
  });
  model.nodes = model.nodes.filter(
    (node) =>
      node.explicit || !model.layers.some((layer) => layer.id === node.id),
  );
  if (
    !model.layers.length &&
    model.nodes.some((node) => node.layerId === DEFAULT_LAYER_ID) &&
    !model.layers.some((layer) => layer.id === DEFAULT_LAYER_ID)
  ) {
    model.layers.push({ id: DEFAULT_LAYER_ID, label: DEFAULT_LAYER_LABEL });
  }
  return model;
};

export interface DomainFrameImportConfig {
  graphMode?: 'dag' | 'process';
}
const nativeSnapshot = (
  model: FlowchartModel,
  scene: 'workflow' | 'architecture',
  config: DomainFrameImportConfig = {},
): FrameSnapshot => {
  const frame = createFrameCell(model.meta.frameId ?? 'mermaid:frame');
  const cells: Record<string, Cell> = { [frame.id]: frame };
  const ids = new Map<string, string>();
  const idFor = (category: string, key: string) => {
    const prefix =
      model.meta.cellIds?.[key] ??
      (category === 'edge' && model.meta.frameId
        ? key
        : `mermaid:${category}:${encodeURIComponent(key)}`);
    let id = prefix,
      suffix = 0;
    while (cells[id]) id = `${prefix}:${++suffix}`;
    return id;
  };
  const add = (cell: Cell, key?: string) => {
    const item = key
      ? [...model.nodes, ...model.layers].find((item) => item.id === key)
      : undefined;
    if (
      isNodeCell(cell) &&
      item?.authoredStyle &&
      Object.keys(item.authoredStyle).length
    ) {
      cell.appearance = {
        ...cell.appearance,
        ...authoredAppearance(item.authoredStyle),
      };
      if (item.authoredStyle.color)
        cell.content = {
          ...cell.content,
          text: authoredText(cell.content?.label ?? '', item.authoredStyle),
        };
    }
    cells[cell.id] = cell;
    frame.children.push(cell.id);
    if (key) ids.set(key, cell.id);
  };
  if (scene === 'architecture') {
    const layers = model.layers.length
      ? model.layers
      : [{ id: DEFAULT_LAYER_ID, label: DEFAULT_LAYER_LABEL }];
    const assigned = new Set<string>();
    const makeModule = (item: ParsedNode) => {
      const shape =
        item.shape === 'decision'
          ? 'decision'
          : item.shape === 'store'
            ? 'store'
            : 'box';
      const node = createArchitectureModuleCell(
        idFor('module', item.id),
        shape,
      );
      node.content = { label: item.label };
      const position = model.positions[item.id];
      if (position) {
        node.geometry = { ...node.geometry, ...position, derived: false };
        node.data = { shape, placed: true };
      }
      add(node, item.id);
      assigned.add(item.id);
      return node;
    };
    for (const [at, layer] of layers.entries()) {
      const cell = createArchitectureLayerCell(
        idFor('layer', layer.id),
        String(at).padStart(8, '0'),
      );
      cell.content = { label: layer.label };
      const bounds = model.meta.layerBounds?.[layer.id];
      const position = bounds ?? model.positions[layer.id];
      if (position)
        cell.geometry = { ...cell.geometry, ...position, derived: false };
      add(cell, layer.id);
      for (const item of model.nodes.filter(
        (node) => node.layerId === layer.id,
      ))
        cell.data!.memberIds.push(makeModule(item).id);
    }
    for (const item of model.nodes.filter((node) => !assigned.has(node.id))) {
      const node = makeModule(item);
      node.geometry = { ...node.geometry, derived: false };
      node.data = { ...(node.data as object), placed: true };
    }
  } else {
    const first =
      model.nodes.find((node) => node.id === 'start') ??
      model.nodes.find((node) => node.shape === 'stadium');
    const graphs = model.meta.graphs ?? [
      {
        start: first?.id ?? 'start',
        members: model.nodes.map((node) => node.id),
        mode: config.graphMode ?? 'dag',
        origin: [40, 80] as Point,
      },
    ];
    const assigned = new Set<string>();
    for (const graph of graphs) {
      const item = model.nodes.find((node) => node.id === graph.start);
      const origin = model.positions[graph.start];
      const start = createWorkflowStartCell(
        idFor('start', graph.start),
        origin ? [origin.x, origin.y] : graph.origin,
      );
      start.content = { label: item?.label ?? 'Start' };
      start.data!.graphMode = graph.mode;
      add(start, graph.start);
      assigned.add(graph.start);
      for (const [at, member] of graph.members.entries()) {
        if (member === graph.start) continue;
        const item = model.nodes.find((node) => node.id === member);
        if (!item) throw new Error(`Unknown workflow member: ${member}`);
        if (assigned.has(member))
          throw new Error(
            `Workflow member belongs to multiple graphs: ${member}`,
          );
        const node = createWorkflowTaskCell(
          idFor('node', member),
          item.shape === 'decision',
        );
        const position = model.positions[member];
        node.geometry = {
          ...node.geometry,
          x: position?.x ?? graph.origin[0] + (at + 1) * 200,
          y: position?.y ?? graph.origin[1],
          derived: false,
        };
        node.content = { label: item.label };
        add(node, member);
        start.data!.memberIds.push(node.id);
        assigned.add(member);
      }
    }
    if (model.nodes.some((node) => !assigned.has(node.id)))
      throw new Error('Workflow graph metadata omits nodes');
  }
  for (const [at, edge] of model.edges.entries()) {
    const source = ids.get(edge.source),
      target = ids.get(edge.target);
    if (!source || !target)
      throw new Error('Mermaid edge references a missing node');
    const meta = model.edgeMeta[at];
    const port = (id: string | undefined, fallback: string | undefined) =>
      id === 'out' ? 'right' : id === 'in' ? 'left' : (id ?? fallback);
    const id = idFor('edge', meta?.key ?? `edge-${at + 1}`);
    const sourceNode = cells[source],
      targetNode = cells[target];
    if (!isNodeCell(sourceNode) || !isNodeCell(targetNode))
      throw new Error('Mermaid edge references a non-node');
    const store = { rootId: frame.id, cells };
    add({
      id,
      kind:
        scene === 'architecture'
          ? ArchitectureKind.architectureEdge
          : WorkflowKind.workflowEdge,
      cellType: 'edge',
      source: {
        cellId: source,
        ...(scene === 'workflow'
          ? {
              portId: port(
                meta?.sourcePort,
                defaultWorkflowPort(store, sourceNode, targetNode, 'source'),
              ),
            }
          : meta?.sourcePort
            ? { portId: meta.sourcePort }
            : {}),
      },
      target: {
        cellId: target,
        ...(scene === 'workflow'
          ? {
              portId: port(
                meta?.targetPort,
                defaultWorkflowPort(store, targetNode, sourceNode, 'target'),
              ),
            }
          : meta?.targetPort
            ? { portId: meta.targetPort }
            : {}),
      },
      route: { mode: 'orthogonal' },
      ...(scene === 'architecture' && meta?.relation
        ? { data: { relation: meta.relation } }
        : {}),
      ...(edge.strokeStyle === 'dashed'
        ? { appearance: { strokeStyle: 'dashed' as const } }
        : {}),
      labels: edge.label !== undefined ? [{ text: edge.label }] : [],
      ...(edge.authoredStyle && Object.keys(edge.authoredStyle).length
        ? {
            appearance: {
              ...(edge.strokeStyle === 'dashed'
                ? { strokeStyle: 'dashed' as const }
                : {}),
              ...authoredEdgeAppearance(edge.authoredStyle),
            },
            labels:
              edge.label !== undefined
                ? [
                    {
                      text: edge.label,
                      ...(edge.authoredStyle.color
                        ? {
                            richText: authoredText(
                              edge.label,
                              edge.authoredStyle,
                            ),
                          }
                        : {}),
                    },
                  ]
                : [],
          }
        : {}),
    });
  }
  const registry = createCellRegistry({
    plugins: [
      createDrawPlugin(),
      createWorkflowPlugin(),
      createArchitecturePlugin(),
      createUmlPlugin(),
    ],
  });

  const issues = validateCellStore({ rootId: frame.id, cells }, registry);
  if (issues.length)
    throw new Error(issues.map((issue) => issue.message).join('; '));
  return { store: { rootId: frame.id, cells } };
};
export const parseMermaidToArchitectureFrame = (
  definition: string,
): FrameSnapshot => nativeSnapshot(parseFlowchart(definition), 'architecture');
export const parseMermaidToWorkflowFrame = (
  definition: string,
  config: DomainFrameImportConfig = {},
): FrameSnapshot =>
  nativeSnapshot(parseFlowchart(definition), 'workflow', config);

/** Use Mermaid's full parser for imports; the text metadata supplies stable ids and graph ownership. */
export const flowchartToDomainFrame = (
  graph: Flowchart,
  scene: 'workflow' | 'architecture',
  definition: string,
  config: DomainFrameImportConfig = {},
): FrameSnapshot => {
  const parsed = parseFlowchart(definition);
  const layerOf = new Map<string, string>();
  for (const layer of graph.subGraphs)
    for (const id of layer.nodeIds) layerOf.set(id, layer.id);
  const nodes = Object.values(graph.vertices).filter(
    (node): node is NonNullable<typeof node> => !!node,
  );
  const model: FlowchartModel = {
    layers: graph.subGraphs.map((layer) => ({
      id: layer.id,
      label: layer.text,
      authoredStyle: layer.authoredStyle,
    })),
    nodes: nodes
      .filter((node) => !graph.subGraphs.some((layer) => layer.id === node.id))
      .map((node) => ({
        id: node.id,
        label: node.text,
        authoredStyle: node.authoredStyle,
        shape:
          node.type === 'diamond'
            ? 'decision'
            : node.type === 'stadium'
              ? 'stadium'
              : String(node.type) === 'cylinder'
                ? 'store'
                : 'box',
        layerId: layerOf.get(node.id) ?? DEFAULT_LAYER_ID,
      })),
    edges: graph.edges.map((edge) => ({
      strokeStyle:
        (edge as unknown as { stroke?: string }).stroke === 'dotted'
          ? ('dashed' as const)
          : ('solid' as const),
      source: edge.start,
      target: edge.end,
      authoredStyle: edge.authoredStyle,
      ...(edge.text ? { label: edge.text } : {}),
    })),
    positions: {
      ...Object.fromEntries(
        nodes.map((node) => [node.id, { x: node.x, y: node.y }]),
      ),
      ...parsed.positions,
    },
    edgeMeta: parsed.edgeMeta,
    meta: parsed.meta,
  };
  if (
    !model.layers.length &&
    model.nodes.some((node) => node.layerId === DEFAULT_LAYER_ID) &&
    !model.layers.some((layer) => layer.id === DEFAULT_LAYER_ID)
  )
    model.layers.push({ id: DEFAULT_LAYER_ID, label: DEFAULT_LAYER_LABEL });
  // A node repeated in an enclosing subgraph is owned by the innermost layer.
  return nativeSnapshot(model, scene, config);
};

const assertMermaidExpressible = (snapshot: FrameSnapshot, frameId: string) => {
  const frame = snapshot.store.cells[frameId];
  if (!isFrameCell(frame)) throw new Error('Missing Frame');
  if (frame.groups.length)
    throw new Error('Mermaid cannot express groups. Export JSON instead.');
  for (const id of [...frame.children, ...frame.groups]) {
    const cell = snapshot.store.cells[id];
    if (!cell) continue;
    if (isFrameCell(cell) || cell.cellType === 'group')
      throw new Error(
        'Mermaid cannot express nested frames or groups. Export JSON instead.',
      );
    if (
      cell.kind.startsWith('mind-') ||
      cell.kind === 'mind-root' ||
      cell.kind === 'mind-child'
    )
      throw new Error('Mermaid cannot express mind maps. Export JSON instead.');
  }
};
export const serializeFrameToMermaid = (
  snapshot: FrameSnapshot,
  frameId = snapshot.store.rootId,
): string => {
  const sourceFrame = snapshot.store.cells[frameId];
  if (
    isFrameCell(sourceFrame) &&
    sourceFrame.children.some((id) => snapshot.store.cells[id]?.kind === 'card')
  )
    throw new Error(
      'Mermaid cannot express text cards. Export native JSON instead.',
    );
  if (umlRoot(snapshot.store, frameId))
    return serializeUmlToMermaid(snapshot, frameId);
  const frame = snapshot.store.cells[frameId];
  if (!isFrameCell(frame)) throw new Error('Missing Frame');
  assertMermaidExpressible(snapshot, frameId);
  const nodes = frame.children
    .map((id) => snapshot.store.cells[id])
    .filter(isNodeCell);
  const edges = frame.children
    .map((id) => snapshot.store.cells[id])
    .filter(isEdgeCell);
  const layers = nodes.filter(
    (node) => node.kind === ArchitectureKind.architectureLayer,
  );
  const starts = nodes.filter(
    (node) => node.kind === WorkflowKind.workflowStart,
  );
  const aliases = new Map<string, string>();
  const meta: VerdMeta = {
    frameId,
    cellIds: {},
    positions: {},
    edges: [],
    layerBounds: {},
  };
  for (const [at, node] of nodes.entries()) {
    const alias = `n${at}`;
    aliases.set(node.id, alias);
    meta.cellIds![alias] = node.id;
    if (!node.geometry.derived)
      meta.positions![alias] = { x: node.geometry.x, y: node.geometry.y };
    if (node.kind === 'architecture-layer' && !node.geometry.derived)
      meta.layerBounds![alias] = {
        x: node.geometry.x,
        y: node.geometry.y,
        width: node.geometry.width,
        height: node.geometry.height,
      };
  }
  const lines = ['flowchart LR'];
  const write = (node: NodeCell, indent = '  ') => {
    const geometry = node.geometry.outline;
    const outline = typeof geometry === 'string' ? geometry : geometry?.kind;
    const shape: NodeShape =
      node.kind === WorkflowKind.workflowStart
        ? 'stadium'
        : outline === 'diamond'
          ? 'decision'
          : outline === 'store'
            ? 'store'
            : 'box';
    lines.push(
      `${indent}${nodeSyntax(aliases.get(node.id)!, node.content?.label ?? '', shape)}`,
    );
  };
  if (layers.length) {
    lines[0] = 'flowchart TB';
    for (const layer of layers) {
      lines.push(
        `  subgraph ${aliases.get(layer.id)} [${quote(layer.content?.label ?? '')}]`,
      );
      for (const id of (layer.data as ArchitectureLayerData).memberIds) {
        const node = snapshot.store.cells[id];
        if (!isNodeCell(node)) throw new Error('Missing architecture module');
        write(node, '    ');
      }
      lines.push('  end');
    }
    const assigned = new Set(
      layers.flatMap(
        (layer) => (layer.data as ArchitectureLayerData).memberIds,
      ),
    );
    nodes
      .filter(
        (node) => node.kind === 'architecture-module' && !assigned.has(node.id),
      )
      .forEach((node) => write(node));
  } else {
    if (
      nodes.some(
        (node) => node.cellType === 'frame' || node.kind.startsWith('mind-'),
      )
    )
      throw new Error('This Frame cannot be exported as a Mermaid flowchart');
    nodes.forEach((node) => write(node));
    if (starts.length)
      meta.graphs = starts.map((start) => {
        const data = start.data as WorkflowStartData;
        return {
          start: aliases.get(start.id)!,
          members: data.memberIds.map((id) => aliases.get(id)!),
          mode: data.graphMode,
          origin: data.origin,
        };
      });
  }
  for (const edge of edges) {
    if (!('cellId' in edge.source) || !('cellId' in edge.target))
      throw new Error('Mermaid cannot export free arrow endpoints');
    const source = aliases.get(edge.source.cellId)!,
      target = aliases.get(edge.target.cellId)!;
    const label = edge.labels?.[0]?.text;
    const relation = (
      edge.data as { relation?: 'dependency' | 'flow' } | undefined
    )?.relation;
    const arrow =
      relation === 'dependency' ||
      (!relation && edge.appearance?.strokeStyle === 'dashed')
        ? '-.->'
        : '-->';
    lines.push(
      label
        ? `  ${source} ${arrow}|${quote(label)}| ${target}`
        : `  ${source} ${arrow} ${target}`,
    );
    meta.edges!.push({
      ...(relation ? { relation } : {}),
      source,
      target,
      key: edge.id,
      sourcePort: edge.source.portId,
      targetPort: edge.target.portId,
    });
  }
  lines.splice(1, 0, `%% verd:${JSON.stringify(meta)}`);
  return `${lines.join('\n')}\n`;
};

const nodeSyntax = (id: string, label: string, shape: NodeShape) => {
  const text = quote(label);
  if (shape === 'decision') return `${id}{${text}}`;
  if (shape === 'store') return `${id}[(${text})]`;
  if (shape === 'stadium') return `${id}([${text}])`;
  return `${id}[${text}]`;
};
