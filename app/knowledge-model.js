import {publicationUrl, synthesisChecks} from './synthesis.js';

const rows = (state, key) => Array.isArray(state?.[key]) ? state[key] : [];
const text = value => typeof value === 'string' ? value : value == null ? '' : String(value);
const clean = value => text(value).trim();
const idOf = value => value == null ? '' : String(value);
const unique = values => [...new Set(values.map(idOf).filter(Boolean))];
const keyOf = (type, id) => `${type}:${idOf(id)}`;
const titleOf = record => clean(record?.title) || '(Untitled record)';
const short = value => clean(value).slice(0, 180);
const has = value => Boolean(clean(value));
const validRoles = new Set(['supports', 'challenges', 'context']);

function addIssue(node, issue) {
  if (issue && !node.issues.includes(issue)) node.issues.push(issue);
}

function edgeId({source, target, relation, sourceIndex, synthesisId}) {
  const part = value => encodeURIComponent(text(value));
  return `edge:${part(source)}:${part(relation)}:${part(target)}:${sourceIndex == null ? '-' : sourceIndex}:${part(synthesisId)}`;
}

/**
 * Build a read-only graph from the current thesis workspace state.
 * The graph records links as entered; it does not assess scientific validity.
 */
export function buildKnowledgeGraph(state = {}) {
  const questions = rows(state.project, 'rq');
  const collections = {
    question: questions,
    paper: rows(state, 'papers'),
    synthesis: rows(state, 'syntheses'),
    experiment: rows(state, 'experiments'),
    chapter: rows(state, 'chapters'),
    note: rows(state, 'notes'),
    task: rows(state, 'tasks'),
  };
  const records = Object.fromEntries(Object.entries(collections).map(([type, list]) => [
    type, new Map(list.filter(item => item && item.id != null && idOf(item.id) !== '')
      .map(item => [idOf(item.id), item])),
  ]));
  const nodes = [];
  const nodeByKey = new Map();
  const edges = [];
  const edgeIds = new Set();
  const gaps = [];
  const memberships = new Map();

  const addMembership = (type, id, rqIds) => {
    const key = keyOf(type, id);
    const values = memberships.get(key) || [];
    memberships.set(key, unique([...values, ...rqIds]));
  };

  const directRq = record => unique([record?.rq]);
  const makeNode = (type, record, missing = false, extraRqIds = []) => {
    const id = idOf(record.id);
    const key = keyOf(type, id);
    const status = missing ? 'missing' : text(record.status || (type === 'note' ? record.kind : ''));
    const metadata = [];
    if (status) metadata.push(status);
    if (type === 'paper' && record.verification) metadata.push(`bibliography ${record.verification}`);
    if (type === 'note' && record.updated) metadata.push(`updated ${record.updated}`);
    if (type === 'experiment' && record.seed != null) metadata.push(`seed ${record.seed}`);
    if (type === 'task' && record.due) metadata.push(`due ${record.due}`);
    const node = {
      key, id: record.id, type, title: missing ? `Missing ${type}: ${id}` : titleOf(record),
      subtitle: missing ? 'Referenced record is missing' : short(metadata.join(' · ') || type),
      status, rqIds: unique([...(type === 'question' ? [id] : directRq(record)), ...extraRqIds]), issues: [], missing,
      record,
    };
    nodeByKey.set(key, node);
    nodes.push(node);
    return node;
  };

  for (const [type, list] of Object.entries(collections)) {
    for (const record of list) {
      if (!record || record.id == null || idOf(record.id) === '') continue;
      makeNode(type, record);
    }
  }

  const ensureNode = (type, id) => {
    const normalizedId = idOf(id);
    if (!normalizedId) return null;
    const key = keyOf(type, normalizedId);
    const existing = nodeByKey.get(key);
    if (existing) return existing;
    const record = records[type]?.get(normalizedId);
    if (record) return makeNode(type, record, false, memberships.get(key) || []);
    const placeholder = makeNode(type, {id: normalizedId}, true, memberships.get(key) || []);
    addIssue(placeholder, `Restore or review the missing ${type} record “${normalizedId}”.`);
    return placeholder;
  };

  const addEdge = ({
    sourceType, sourceId, targetType, targetId, relation, label,
    locator = '', detail = '', sourceIndex = null, synthesisId = '',
  }) => {
    const sourceNode = ensureNode(sourceType, sourceId);
    const targetNode = ensureNode(targetType, targetId);
    if (!sourceNode || !targetNode) return null;
    const edge = {
      id: edgeId({source: sourceNode.key, target: targetNode.key, relation, sourceIndex, synthesisId}),
      source: sourceNode.key, target: targetNode.key, relation, label,
      locator: text(locator), detail: text(detail), sourceIndex, synthesisId: idOf(synthesisId),
    };
    if (!edgeIds.has(edge.id)) {
      edgeIds.add(edge.id);
      edges.push(edge);
    }
    return edge;
  };

  const addGap = ({id, node, type, title, message}) => {
    if (!node) return;
    addIssue(node, message);
    if (!gaps.some(gap => gap.id === id)) gaps.push({id, nodeKey: node.key, type, title, message});
  };

  // Membership is deliberately one hop from a synthesis's explicit links.
  for (const synthesis of collections.synthesis) {
    if (!synthesis || synthesis.id == null) continue;
    const rqIds = directRq(synthesis);
    for (const source of Array.isArray(synthesis.paperSources) ? synthesis.paperSources : [])
      addMembership('paper', source?.paperId, rqIds);
    for (const experimentId of Array.isArray(synthesis.experimentIds) ? synthesis.experimentIds : [])
      addMembership('experiment', experimentId, rqIds);
    addMembership('chapter', synthesis.chapterId, rqIds);
    for (const task of collections.task)
      if (idOf(task?.synthesisId) === idOf(synthesis.id)) addMembership('task', task.id, rqIds);
  }
  // A note's explicit paper/chapter link and a task's reading link can reuse
  // that record's synthesis membership. Read from the membership table only,
  // never from propagated node rqIds, so this cannot spread graph-wide.
  for (const note of collections.note) {
    if (!note || note.id == null) continue;
    addMembership('note', note.id, [
      ...(memberships.get(keyOf('paper', note.paperId)) || []),
      ...(memberships.get(keyOf('chapter', note.chapterId)) || []),
    ]);
  }
  for (const task of collections.task) {
    if (!task || task.id == null) continue;
    addMembership('task', task.id, memberships.get(keyOf('paper', task.paperId)) || []);
  }
  // Apply membership additions to the already-created nodes.
  for (const [key, rqIds] of memberships) {
    const node = nodeByKey.get(key);
    if (node) node.rqIds = unique([...node.rqIds, ...rqIds]);
  }

  for (const paper of collections.paper) {
    if (!paper || paper.id == null) continue;
    if (has(paper.rq)) addEdge({
      sourceType: 'paper', sourceId: paper.id, targetType: 'question', targetId: paper.rq,
      relation: 'filed-under', label: `Filed under ${paper.rq}`,
    });
  }
  for (const synthesis of collections.synthesis) {
    if (!synthesis || synthesis.id == null) continue;
    if (has(synthesis.rq)) addEdge({
      sourceType: 'synthesis', sourceId: synthesis.id, targetType: 'question', targetId: synthesis.rq,
      relation: 'addresses', label: `Addresses ${synthesis.rq}`, synthesisId: synthesis.id,
    });
    if (has(synthesis.chapterId)) {
      const stateLabel = synthesis.status === 'used' ? 'Used in draft'
        : synthesis.status === 'draft' ? 'Planned contribution' : 'Ready to write for chapter';
      addEdge({
        sourceType: 'synthesis', sourceId: synthesis.id, targetType: 'chapter', targetId: synthesis.chapterId,
        relation: 'contributes-to', label: stateLabel, detail: synthesis.claim || '',
        synthesisId: synthesis.id,
      });
    }
    for (const [sourceIndex, source] of (Array.isArray(synthesis.paperSources) ? synthesis.paperSources : []).entries()) {
      if (!source || !has(source.paperId)) continue;
      const role = text(source.role), classified = validRoles.has(role);
      if (!classified) {
        const missingOrExisting = ensureNode('paper', source.paperId);
        const issue = `Choose the evidence role for paper “${idOf(source.paperId)}”.`;
        addIssue(nodeByKey.get(keyOf('synthesis', synthesis.id)), issue);
        if (missingOrExisting?.missing) addIssue(missingOrExisting, issue);
      }
      addEdge({
        sourceType: 'paper', sourceId: source.paperId,
        targetType: 'synthesis', targetId: synthesis.id,
        relation: classified ? role : 'unclassified',
        label: classified ? role : 'Evidence role not set',
        locator: source.locator || '', detail: source.summary || '',
        sourceIndex, synthesisId: synthesis.id,
      });
    }
    for (const experimentId of Array.isArray(synthesis.experimentIds) ? synthesis.experimentIds : []) {
      if (!has(experimentId)) continue;
      addEdge({
        sourceType: 'experiment', sourceId: experimentId,
        targetType: 'synthesis', targetId: synthesis.id,
        relation: 'experimental-record', label: 'Recorded experiment link',
        synthesisId: synthesis.id,
      });
    }
  }
  for (const note of collections.note) {
    if (!note || note.id == null) continue;
    if (has(note.paperId)) addEdge({
      sourceType: 'note', sourceId: note.id, targetType: 'paper', targetId: note.paperId,
      relation: 'notes-on', label: 'Notes on',
    });
    if (has(note.chapterId)) addEdge({
      sourceType: 'note', sourceId: note.id, targetType: 'chapter', targetId: note.chapterId,
      relation: 'writing-for', label: 'Writing for',
    });
    if (has(note.rq)) addEdge({
      sourceType: 'note', sourceId: note.id, targetType: 'question', targetId: note.rq,
      relation: 'addresses', label: `Addresses ${note.rq}`,
    });
  }
  for (const task of collections.task) {
    if (!task || task.id == null) continue;
    if (has(task.synthesisId)) addEdge({
      sourceType: 'task', sourceId: task.id, targetType: 'synthesis', targetId: task.synthesisId,
      relation: 'advances', label: 'Advances synthesis', synthesisId: task.synthesisId,
    });
    if (has(task.paperId)) addEdge({
      sourceType: 'task', sourceId: task.id, targetType: 'paper', targetId: task.paperId,
      relation: 'reading-for', label: 'Reading for',
    });
    if (has(task.rq)) addEdge({
      sourceType: 'task', sourceId: task.id, targetType: 'question', targetId: task.rq,
      relation: 'addresses', label: `Addresses ${task.rq}`,
    });
  }
  for (const experiment of collections.experiment) {
    if (experiment && experiment.id != null && has(experiment.rq)) addEdge({
      sourceType: 'experiment', sourceId: experiment.id, targetType: 'question', targetId: experiment.rq,
      relation: 'addresses', label: `Recorded for ${experiment.rq}`,
    });
  }

  const normalizedState = {
    ...state,
    project: {...(state.project || {}), rq: questions},
  };
  for (const synthesis of collections.synthesis) {
    if (!synthesis || synthesis.id == null) continue;
    const node = nodeByKey.get(keyOf('synthesis', synthesis.id));
    const checks = synthesisChecks(normalizedState, synthesis);
    for (const [index, message] of checks.issues.entries()) {
      addGap({
        id: `synthesis-check:${encodeURIComponent(idOf(synthesis.id))}:${index}`,
        node, type: 'synthesis-check', title: 'Complete the synthesis record', message,
      });
    }
    for (const source of Array.isArray(synthesis.paperSources) ? synthesis.paperSources : []) {
      if (source?.paperId && !records.paper.has(idOf(source.paperId))) {
        const missing = nodeByKey.get(keyOf('paper', source.paperId));
        const issue = `This synthesis refers to missing paper “${idOf(source.paperId)}”; its saved locator and contribution remain available.`;
        addIssue(node, issue);
        if (missing) addIssue(missing, issue);
      }
    }
    for (const experimentId of Array.isArray(synthesis.experimentIds) ? synthesis.experimentIds : []) {
      if (experimentId && !records.experiment.has(idOf(experimentId))) {
        const missing = nodeByKey.get(keyOf('experiment', experimentId));
        const issue = `This synthesis refers to missing experiment “${idOf(experimentId)}”.`;
        addIssue(node, issue);
        if (missing) addIssue(missing, issue);
      }
    }
  }

  for (const question of questions) {
    if (!question || question.id == null) continue;
    const node = nodeByKey.get(keyOf('question', question.id));
    if (!collections.synthesis.some(synthesis => idOf(synthesis?.rq) === idOf(question.id))) {
      addGap({
        id: `question-without-synthesis:${encodeURIComponent(idOf(question.id))}`,
        node, type: 'question-without-synthesis', title: 'No synthesis linked',
        message: 'Create a synthesis for this research question when you have a claim or comparison to record.',
      });
    }
  }

  for (const chapter of collections.chapter) {
    if (!chapter || chapter.id == null) continue;
    const node = nodeByKey.get(keyOf('chapter', chapter.id));
    if (!collections.synthesis.some(synthesis => idOf(synthesis?.chapterId) === idOf(chapter.id))) {
      addGap({
        id: `chapter-without-argument:${encodeURIComponent(idOf(chapter.id))}`,
        node, type: 'chapter-without-argument', title: 'No linked argument',
        message: 'Link a synthesis to this chapter when an argument is ready to support its draft.',
      });
    }
  }

  const usedPaperIds = new Set(collections.synthesis.flatMap(synthesis =>
    (Array.isArray(synthesis?.paperSources) ? synthesis.paperSources : [])
      .map(source => idOf(source?.paperId)).filter(Boolean)));
  for (const paper of collections.paper) {
    if (!paper || paper.id == null) continue;
    const node = nodeByKey.get(keyOf('paper', paper.id));
    const missingFields = [];
    if (paper.verification !== 'verified') missingFields.push('original publication check');
    if (!has(paper.title)) missingFields.push('title');
    if (!has(paper.authors)) missingFields.push('authors');
    if (!has(paper.year)) missingFields.push('year');
    if (!has(paper.venue)) missingFields.push('venue');
    if (!publicationUrl(paper)) missingFields.push('publication URL or DOI');
    if (missingFields.length) {
      addGap({
        id: `paper-metadata:${encodeURIComponent(idOf(paper.id))}`,
        node, type: 'paper-metadata', title: 'Check publication metadata',
        message: `Verify the original publication details: ${missingFields.join(', ')}.`,
      });
    }
    if (!usedPaperIds.has(idOf(paper.id))) {
      addGap({
        id: `paper-not-linked:${encodeURIComponent(idOf(paper.id))}`,
        node, type: 'paper-not-linked', title: 'Not linked to an argument',
        message: 'If this paper informs a claim, link it to a synthesis with an exact locator and contribution summary; otherwise keep it as a candidate for later review.',
      });
    }
  }

  const linkedExperimentIds = new Set(collections.synthesis.flatMap(synthesis =>
    (Array.isArray(synthesis?.experimentIds) ? synthesis.experimentIds : []).map(idOf).filter(Boolean)));
  for (const experimentId of linkedExperimentIds) {
    const experiment = records.experiment.get(experimentId);
    const node = nodeByKey.get(keyOf('experiment', experimentId));
    if (experiment && ['complete', 'failed'].includes(experiment.status)
      && has(experiment.result) && has(experiment.artifact)) continue;
    const missing = [];
    if (!experiment) missing.push('experiment record');
    else {
      if (!['complete', 'failed'].includes(experiment.status)) missing.push('actual run status');
      if (!has(experiment.result)) missing.push('observed outcome');
      if (!has(experiment.artifact)) missing.push('artifact path');
    }
    const message = `Record the actual ${missing.join(', ')} for this linked experiment.`;
    addGap({
      id: `experiment-outcome:${encodeURIComponent(experimentId)}`,
      node: node || nodeByKey.get(keyOf('synthesis', collections.synthesis.find(s =>
        (s.experimentIds || []).some(id => idOf(id) === experimentId))?.id)),
      type: 'experiment-outcome', title: 'Record experiment outcome and artifact', message,
    });
  }

  for (const node of nodes) {
    if (node.missing && !gaps.some(gap => gap.nodeKey === node.key && gap.type === 'missing-reference')) {
      addGap({
        id: `missing-reference:${encodeURIComponent(node.key)}`,
        node, type: 'missing-reference', title: `Missing ${node.type} record`,
        message: `Restore or review the referenced ${node.type} record “${idOf(node.id)}”.`,
      });
    }
  }

  return {nodes, edges, gaps};
}

/**
 * Filter a graph by question, raw record text, types, and evidence gaps.
 * Query and gap modes include one adjacent layer of in-scope context.
 */
export function filterKnowledgeGraph(graph, {
  rqId = '', query = '', nodeTypes = null, gapsOnly = false,
} = {}) {
  const nodes = Array.isArray(graph?.nodes) ? graph.nodes : [];
  const edges = Array.isArray(graph?.edges) ? graph.edges : [];
  const gaps = Array.isArray(graph?.gaps) ? graph.gaps : [];
  const allowedTypes = nodeTypes == null ? null : new Set(nodeTypes);
  const normalizedQuery = clean(query).toLocaleLowerCase();
  const eligible = node => (!rqId || (node.rqIds || []).includes(rqId))
    && (!allowedTypes || allowedTypes.has(node.type));
  const issueKeys = new Set([
    ...nodes.filter(node => (node.issues || []).length).map(node => node.key),
    ...gaps.map(gap => gap.nodeKey),
  ]);
  const base = nodes.filter(node => {
    if (!eligible(node)) return false;
    if (normalizedQuery) {
      const recordText = node.record == null ? '' : JSON.stringify(node.record);
      const searchable = `${node.title || ''}\n${node.subtitle || ''}\n${recordText}`.toLocaleLowerCase();
      if (!searchable.includes(normalizedQuery)) return false;
    }
    return !gapsOnly || issueKeys.has(node.key);
  });
  const seedKeys = new Set(base.map(node => node.key));
  const contextKeys = new Set();
  if (normalizedQuery || gapsOnly) {
    for (const edge of edges) {
      if (seedKeys.has(edge.source)) {
        const neighbor = nodes.find(node => node.key === edge.target);
        if (neighbor && eligible(neighbor)) contextKeys.add(neighbor.key);
      }
      if (seedKeys.has(edge.target)) {
        const neighbor = nodes.find(node => node.key === edge.source);
        if (neighbor && eligible(neighbor)) contextKeys.add(neighbor.key);
      }
    }
  }
  const selectedKeys = new Set([...seedKeys, ...contextKeys]);
  const selectedNodes = nodes.filter(node => selectedKeys.has(node.key));
  const selectedEdges = edges.filter(edge => selectedKeys.has(edge.source) && selectedKeys.has(edge.target));
  const selectedGaps = gaps.filter(gap => selectedKeys.has(gap.nodeKey));
  return {
    nodes: selectedNodes.map(node => ({...node, rqIds: [...node.rqIds], issues: [...node.issues]})),
    edges: selectedEdges.map(edge => ({...edge})),
    gaps: selectedGaps.map(gap => ({...gap})),
  };
}
