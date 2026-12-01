// 仅在独立测试文档的浏览器控制台执行。
// 前置：加载 style-remover.js，并将专用 Protyle 实例设为 window.__scratchTest.editor。
// 会改写该测试文档的第一个段落，不要传入日常笔记的编辑器。
(async () => {
    const editor = window.__scratchTest?.editor;
    if (!editor || !window.__siyuanStyleRemover) throw Error('请先准备专用测试编辑器和修复版脚本');
    const root = editor.protyle.wysiwyg.element;
    const id = root.querySelector('.p[data-node-id]').dataset.nodeId;
    const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
    const block = () => root.querySelector(`[data-node-id="${id}"]`);
    const editable = () => block().querySelector('[contenteditable="true"]');
    const assert = (ok, message) => { if (!ok) throw Error(message); };
    const results = [];
    const savedText = element => {
        const copy = element.cloneNode(true);
        copy.querySelectorAll('br').forEach(br => br.replaceWith('\n'));
        return copy.textContent;
    };
    function characters(element = editable()) {
        const chars = [];
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const styled = !!node.parentElement.closest('span[style]:not([style=""])');
            const semantic = [];
            for (let p = node.parentElement; p && p !== element; p = p.parentElement) {
                semantic.push(...(p.getAttribute('data-type') || '').split(' ').filter(t => t && t !== 'text'));
            }
            for (let i = 0; i < node.length; i++) chars.push({ styled, semantic: semantic.sort().join(' ') });
        }
        return chars;
    }
    const cases = [
        { name: '嵌套样式选中间文字', html: '<span data-type="text" style="color:red">甲<span data-type="strong">乙丙</span>丁</span>', start: [1, 0], end: [1, 1], expected: 'applied' },
        { name: '样式首字符', html: '<span data-type="text" style="color:red">甲乙丙丁</span>', start: [0, 0], end: [0, 1], expected: 'applied' },
        { name: '样式尾字符', html: '<span data-type="text" style="color:red">甲乙丙丁</span>', start: [0, 3], end: [0, 4], expected: 'applied' },
        { name: '跨两个样式', html: '<span data-type="text" style="color:red">甲乙</span><span data-type="text" style="background-color:yellow">丙丁</span>', start: [0, 1], end: [1, 1], expected: 'applied' },
        { name: '普通文字止于样式开头', html: '甲<span data-type="text" style="color:red">乙丙</span>丁', start: [0, 0], end: [1, 0], expected: 'unchanged' },
        { name: '样式结尾到普通文字', html: '甲<span data-type="text" style="color:red">乙丙</span>丁', start: [1, 2], end: [2, 1], expected: 'unchanged' },
        { name: '无样式文字', html: '甲乙丙丁', start: [0, 0], end: [0, 4], expected: 'unchanged' },
        { name: '元素边界选中整个样式', html: '甲<span data-type="text" style="color:red">乙丙</span>丁', elementRange: [1, 2], expected: 'applied' },
        { name: '保留链接与加粗', html: '<span data-type="a strong text" data-href="https://example.com" style="color:red">甲乙丙丁</span>', start: [0, 1], end: [0, 3], expected: 'applied' },
        { name: '表情和中文', html: '<span data-type="text" style="color:red">甲😀乙</span>', start: [0, 1], end: [0, 3], expected: 'applied' },
        { name: '换行两侧', html: '<span data-type="text" style="color:red">甲乙<br>丙丁</span>', start: [0, 1], end: [1, 1], expected: 'applied' },
    ];
    for (const item of cases) {
        editor.updateBatchTransaction([block()], el => {
            el.removeAttribute('style');
            el.querySelector('[contenteditable="true"]').innerHTML = item.html;
        });
        await sleep(600);
        const before = editable().textContent;
        const beforeSaved = savedText(editable());
        const nodes = [];
        const walker = document.createTreeWalker(editable(), NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n);
        const range = document.createRange();
        if (item.elementRange) {
            range.setStart(editable(), item.elementRange[0]);
            range.setEnd(editable(), item.elementRange[1]);
        } else {
            range.setStart(nodes[item.start[0]], item.start[1]);
            range.setEnd(nodes[item.end[0]], item.end[1]);
        }
        const selection = getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        const prefix = document.createRange();
        prefix.selectNodeContents(editable());
        prefix.setEnd(range.startContainer, range.startOffset);
        const startOffset = prefix.toString().length;
        const endOffset = startOffset + range.toString().length;
        const beforeChars = characters();
        const breaks = editable().querySelectorAll('br').length;
        const layout = siyuan.layout.centerLayout;
        let result;
        try {
            siyuan.layout.centerLayout = { children: [{ model: { editor } }] };
            result = window.__siyuanStyleRemover.run();
        } finally {
            siyuan.layout.centerLayout = layout;
        }
        await sleep(600);
        assert(result === item.expected, item.name + ': 分支错误 ' + result);
        assert(editable().textContent === before, item.name + ': 文本发生变化');
        const afterChars = characters();
        assert(editable().querySelectorAll('br').length === breaks, item.name + ': 换行发生变化');
        afterChars.forEach((char, index) => {
            assert(char.semantic === beforeChars[index].semantic, item.name + ': 链接/加粗等格式改变');
            const selected = index >= startOffset && index < endOffset;
            assert(char.styled === (selected ? false : beforeChars[index].styled), item.name + ': 样式范围不正确');
        });
        const response = await fetch('/api/block/getBlockDOM', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }),
        }).then(r => r.json());
        assert(response.code === 0, '读取保存结果失败');
        const saved = document.createElement('div');
        saved.innerHTML = response.data.dom;
        assert(savedText(saved.querySelector('[contenteditable="true"]')) === beforeSaved, item.name + ': 保存后的文本发生变化');
        results.push({ name: item.name, result, text: before, html: editable().innerHTML });
    }
    const repeatLayout = siyuan.layout.centerLayout;
    try {
        siyuan.layout.centerLayout = { children: [{ model: { editor } }] };
        assert(window.__siyuanStyleRemover.run() === 'unchanged', '重复执行不应再次修改');
    } finally {
        siyuan.layout.centerLayout = repeatLayout;
    }
    await editor.protyle.undo.undo(editor.protyle);
    await sleep(600);
    assert(characters().every(char => char.styled), '选区撤销没有恢复外观');
    assert(savedText(editable()) === '甲乙\n丙丁', '选区撤销改变文字');
    await editor.protyle.undo.redo(editor.protyle);
    await sleep(600);
    assert(savedText(editable()) === '甲乙\n丙丁', '选区重做改变文字');
    assert(characters().map(char => char.styled).join() === 'true,false,false,true', '选区重做范围不正确');
    results.push({ name: '选区重复执行、撤销和重做', result: 'passed' });
    editor.updateBatchTransaction([block()], el => {
        el.style.color = 'red';
        el.querySelector('[contenteditable="true"]').innerHTML = '光标测试';
    });
    await sleep(600);
    const range = document.createRange();
    range.setStart(editable().firstChild, 2);
    range.collapse(true);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
    const layout = siyuan.layout.centerLayout;
    let blockedOldListener = true;
    const oldProbe = () => { blockedOldListener = false; };
    document.addEventListener('keydown', oldProbe, true);
    try {
        siyuan.layout.centerLayout = { children: [{ model: { editor } }] };
        editable().dispatchEvent(new KeyboardEvent('keydown', { key: 'x', altKey: true, bubbles: true, cancelable: true }));
    } finally {
        siyuan.layout.centerLayout = layout;
        document.removeEventListener('keydown', oldProbe, true);
    }
    await sleep(600);
    assert(!block().style.color && editable().textContent === '光标测试', '光标清除块样式失败');
    assert(blockedOldListener, '旧监听器没有被阻止');
    await editor.protyle.undo.undo(editor.protyle);
    await sleep(600);
    assert(block().style.color === 'red' && editable().textContent === '光标测试', '撤销没有恢复块样式');
    await editor.protyle.undo.redo(editor.protyle);
    await sleep(600);
    assert(!block().style.color && editable().textContent === '光标测试', '重做失败');
    results.push({ name: '光标快捷键、旧监听隔离、撤销和重做', result: 'passed' });

    const other = document.createElement('div');
    other.className = 'p';
    other.innerHTML = '<div contenteditable="true">跨块测试</div>';
    root.append(other);
    range.setStart(editable().firstChild, 0);
    range.setEnd(other.firstChild.firstChild, 1);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
    try {
        siyuan.layout.centerLayout = { children: [{ model: { editor } }] };
        assert(window.__siyuanStyleRemover.run() === 'cross-block', '跨块未拦截');
    } finally {
        siyuan.layout.centerLayout = layout;
        getSelection().removeAllRanges();
        other.remove();
    }
    results.push({ name: '跨块选区不修改', result: 'passed' });
    return results;
})();
