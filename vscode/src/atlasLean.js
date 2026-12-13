'use strict';

const { digest } = require('./navigation');

function writtenLeanDeclarations(source) {
    const written = /^(?:(?:private|protected|public)[ \t]+)?(?:theorem|lemma)[ \t]+([\p{L}_][\p{L}\p{N}_'.]*)(?=\s|[([{:]|$)/gmu;
    const declarations = [...source.matchAll(written)];
    return declarations.map((match, index) => ({
        name: match[1],
        start: match.index,
        end: declarations[index + 1]?.index ?? source.length,
    }));
}

function inspectLeanSource({source, declaration, selection}) {
    const {start, end} = selection;
    const matching = writtenLeanDeclarations(source).filter(item => (!declaration || item.name === declaration ||
        declaration.endsWith('.' + item.name)) && (start === end
        ? item.start <= start && start < item.end
        : start < item.end && item.start < end));
    if (matching.length !== 1) return null;
    const item = matching[0];
    const text = source.slice(item.start, item.end);
    const assignment = text.indexOf(':=');
    const proofStart = assignment < 0 ? null : item.start + assignment + 2;
    return {
        declaration: item.name, sourceSpan: {start: item.start, end: item.end},
        writtenStatement: text.slice(0, assignment < 0 ? text.length : assignment).trimEnd(),
        proofSpan: proofStart === null ? null : {start: proofStart, end: item.end},
        proofValue: 'unavailable', typeConstants: null, valueConstants: null, localSteps: [],
        sourceDigest: digest(source), observations: 'source-only',
        entries: [{kind: 'theorem', ...item, text}],
    };
}

async function extractLeanAtlas(vscode, editor, source, selection) {
    const cursor = editor.document.offsetAt(editor.selection.active);
    const start = selection?.start ?? cursor;
    const head = /\b(?:theorem|lemma)\s+([\p{L}\p{N}_'.]+)\b/gu;
    const candidates = [...source.text.matchAll(head)];
    const named = candidates.find(match => selection && match.index >= start && match.index < selection.end) ||
        candidates.filter(match => match.index <= start).at(-1) || candidates[0];
    const name = await vscode.window.showInputBox({
        title: 'Outline a Lean theorem', prompt: 'Qualified name of the theorem to inspect', value: named?.[1] || '',
    });
    if (!name?.trim()) return;
    const match = candidates.find(item => item[1] === name || name.endsWith('.' + item[1])) || named;
    const range = selection || (match ? { start: match.index, end: candidates.find(item => item.index > match.index)?.index ?? source.text.length }
        : { start: 0, end: source.text.length });
    const written = inspectLeanSource({ source: source.text, declaration: name, selection: range });
    const writtenProof = written?.proofSpan;
    const entry = {
        id: 'lean-theorem', kind: 'theorem', title: name,
        start: written?.sourceSpan.start ?? range.start, end: written?.sourceSpan.end ?? range.end,
        selected: true,
        statement: writtenProof ? { start: written.sourceSpan.start, end: writtenProof.start } : written?.sourceSpan || range,
        ...(writtenProof && writtenProof.end > writtenProof.start ? { proof: writtenProof } : {}),
    };
    const extraction = { selection: range, entries: [entry], references: [], limitations: [], ...(written ? { lean: written } : {}) };
    extraction.limitations.push('Lean source reading only. Theorem checking and proof-value extraction are separate actions outside this workflow.');
    return extraction;
}

module.exports = { inspectLeanSource, writtenLeanDeclarations, extractLeanAtlas };
