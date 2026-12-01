// 外观刮擦 v13.1：思源桌面端 / 网页端代码片段，Alt+X。
// 有外观时清除；无外观时交回思源，应用上次使用的外观。
// 依赖思源内部编辑器接口，升级后请回归测试。验证版本见 README。
(() => {
    'use strict';
    const key = '__siyuanStyleRemover';
    window[key]?.destroy();
    const blockAppearance = ['color', 'background-color', 'font-size', 'font-family',
        '-webkit-text-fill-color', '-webkit-text-stroke', '-webkit-text-stroke-width',
        '-webkit-text-stroke-color', 'text-shadow', '--b3-parent-background'];
    const hasBlockAppearance = block => blockAppearance.some(name => block.style.getPropertyValue(name).trim());

    function findEditor(block) {
        const editors = [];
        const walk = node => {
            if (node?.model?.editor) editors.push(node.model.editor);
            node?.children?.forEach(walk);
        };
        walk(window.siyuan?.layout?.centerLayout);
        for (const dialog of window.siyuan?.dialogs || []) {
            editors.push(...Object.values(dialog.editors || {}));
        }
        for (const panel of window.siyuan?.blockPanels || []) {
            editors.push(...(panel.editors || []));
        }
        return editors.find(editor => editor?.protyle?.wysiwyg?.element.contains(block));
    }

    const elementOf = node => node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement;

    function context() {
        const selection = window.getSelection();
        if (!selection?.rangeCount) return null;
        const range = selection.getRangeAt(0);
        const block = elementOf(range.startContainer)?.closest('.p[data-node-id]');
        const editable = elementOf(range.startContainer)?.closest('[contenteditable="true"]');
        if (!block || !editable || !block.contains(editable)) return null;
        const editor = findEditor(block);
        if (!editor || editor.protyle.disabled) return null;
        return { range, block, editable, editor };
    }

    // 只计算实际选中的文字；仅触碰样式边缘不算选中。
    function hasSelectedStyle(range, editable) {
        const walker = document.createTreeWalker(editable, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            if (!node.parentElement.closest('span[style]:not([style=""])')) continue;
            if (!range.intersectsNode(node)) continue;
            const part = document.createRange();
            part.selectNodeContents(node);
            if (range.compareBoundaryPoints(Range.START_TO_START, part) > 0) {
                part.setStart(range.startContainer, range.startOffset);
            }
            if (range.compareBoundaryPoints(Range.END_TO_END, part) < 0) {
                part.setEnd(range.endContainer, range.endOffset);
            }
            if (!part.collapsed && part.toString().length > 0) return true;
        }
        return false;
    }

    function textOffset(editable, node, offset) {
        const prefix = document.createRange();
        prefix.selectNodeContents(editable);
        prefix.setEnd(node, offset);
        return prefix.toString().length;
    }

    // 按整个编辑区域的文字位置分段，绝不把子节点偏移当成父元素偏移。
    // 每个字符只进入前段、选中段、后段之一；嵌套格式随所属片段保留。
    function clearSelectedStyle(editable, start, end) {
        let position = 0;
        function split(node) {
            if (node.nodeType === Node.TEXT_NODE) {
                const from = position;
                position += node.length;
                return [[0, from, Math.min(position, start)],
                    [1, Math.max(from, start), Math.min(position, end)],
                    [2, Math.max(from, end), position]]
                    .filter(([, left, right]) => left < right)
                    .map(([phase, left, right]) => ({ phase,
                        node: document.createTextNode(node.data.slice(left - from, right - from)) }));
            }
            if (!node.childNodes.length) {
                return [{ phase: position < start ? 0 : position < end ? 1 : 2, node: node.cloneNode(true) }];
            }
            const parts = Array.from(node.childNodes).flatMap(split);
            const groups = [];
            for (const part of parts) {
                let group = groups.at(-1);
                if (!group || group.phase !== part.phase) {
                    group = { phase: part.phase, node: node.cloneNode(false) };
                    if (part.phase === 1 && group.node.nodeType === Node.ELEMENT_NODE &&
                        group.node.matches('span[style]')) {
                        group.node.removeAttribute('style');
                        const types = (group.node.getAttribute('data-type') || '').split(' ')
                            .filter(type => type && type !== 'text');
                        if (types.length) group.node.setAttribute('data-type', types.join(' '));
                        else group.node.removeAttribute('data-type');
                    }
                    groups.push(group);
                }
                group.node.append(part.node);
            }
            return groups;
        }
        const result = editable.cloneNode(false);
        result.append(...Array.from(editable.childNodes).flatMap(split).map(part => part.node));
        if (result.textContent !== editable.textContent) throw Error('文本完整性检查失败');
        return result;
    }

    function restoreSelection(editable, start, end) {
        const walker = document.createTreeWalker(editable, NodeFilter.SHOW_TEXT);
        const range = document.createRange();
        let position = 0;
        let started = false;
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const next = position + node.length;
            if (!started && start <= next) {
                range.setStart(node, start - position);
                started = true;
            }
            if (started && end <= next) {
                range.setEnd(node, end - position);
                const selection = getSelection();
                selection.removeAllRanges();
                selection.addRange(range);
                return;
            }
            position = next;
        }
    }

    function run(current = context()) {
        if (!current) return 'unsupported';
        const { range, block, editable, editor } = current;
        // 跨块和跨编辑区域不执行，避免把另一块的内容合并进当前块。
        if (!editable.contains(range.endContainer)) return 'cross-block';
        if (typeof editor.updateBatchTransaction !== 'function') return 'unsupported';
        if (range.collapsed) {
            if (!hasBlockAppearance(block)) return 'unchanged';
            editor.updateBatchTransaction([block], element => {
                blockAppearance.forEach(name => element.style.removeProperty(name));
                if (!element.getAttribute('style')?.trim()) element.removeAttribute('style');
            });
        } else {
            if (!hasSelectedStyle(range, editable)) return 'unchanged';
            const start = textOffset(editable, range.startContainer, range.startOffset);
            const end = textOffset(editable, range.endContainer, range.endOffset);
            const result = clearSelectedStyle(editable, start, end);
            editor.updateBatchTransaction([block], () => {
                editable.replaceChildren(...result.childNodes);
                restoreSelection(editable, start, end);
            });
        }
        return 'applied';
    }

    function onKeydown(event) {
        if (event.isComposing || event.repeat || !event.altKey || event.ctrlKey ||
            event.shiftKey || event.metaKey || event.key.toLowerCase() !== 'x') return;
        const current = context();
        if (!current) return;
        if (!current.editable.contains(current.range.endContainer)) return;
        // Alt+X 同时是思源“最近外观”的快捷键，无可擦除外观时必须放行。
        if (current.range.collapsed ? !hasBlockAppearance(current.block) :
            !hasSelectedStyle(current.range, current.editable)) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        try {
            run(current);
        } catch (error) {
            console.error('[外观刮擦] 操作失败，未尝试重建或补写文本。', error);
        }
    }

    // 仅在擦除时阻止后续处理；重复加载新版时移除旧监听。
    window.addEventListener('keydown', onKeydown, true);
    window[key] = {
        run: () => run(),
        destroy() {
            window.removeEventListener('keydown', onKeydown, true);
            delete window[key];
        },
    };
})();
