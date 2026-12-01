// 与 browser-regression.js 使用同一专用测试编辑器，禁止指向日常笔记。
(async () => {
    const editor = window.__scratchTest.editor;
    const root = editor.protyle.wysiwyg.element;
    const id = root.querySelector('.p[data-node-id]').dataset.nodeId;
    const block = () => root.querySelector(`[data-node-id="${id}"]`);
    const editable = () => block().querySelector('[contenteditable="true"]');
    const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
    const assert = (condition, message) => { if (!condition) throw Error(message); };
    const recent = JSON.stringify(siyuan.storage['local-fontstyles']);
    const results = [];
    const select = collapsed => {
        editable().focus();
        const range = document.createRange();
        range.selectNodeContents(editable());
        if (collapsed) range.collapse(true);
        getSelection().removeAllRanges();
        getSelection().addRange(range);
    };
    const press = (ctrlKey = false) => {
        const layout = siyuan.layout.centerLayout;
        try {
            siyuan.layout.centerLayout = { children: [{ model: { editor } }] };
            editable().dispatchEvent(new KeyboardEvent('keydown', {
                key: 'x', code: 'KeyX', keyCode: 88, which: 88,
                altKey: true, ctrlKey, bubbles: true, cancelable: true,
            }));
        } finally {
            siyuan.layout.centerLayout = layout;
        }
    };
    for (const collapsed of [false, true]) {
        editor.updateBatchTransaction([block()], el => {
            el.removeAttribute('style');
            el.style.setProperty('--style-remover-test-helper', '7px');
            el.querySelector('[contenteditable="true"]').textContent = '最近外观测试';
        });
        await sleep(600);
        select(collapsed);
        press();
        await sleep(600);
        const styled = () => collapsed ? block().style.color : editable().querySelector('span[style]')?.style.color;
        const firstColor = styled();
        assert(!!firstColor, '无外观时没有应用最近外观');
        select(collapsed);
        press();
        await sleep(600);
        assert(!styled(), '已有外观时未清除');
        assert(block().style.getPropertyValue('--style-remover-test-helper') === '7px', '插件辅助样式被删除');
        select(collapsed);
        press();
        await sleep(600);
        assert(styled() === firstColor, '再次按快捷键没有恢复最近外观');
        assert(editable().textContent === '最近外观测试', '快捷键导致文本变化');
        assert(JSON.stringify(siyuan.storage['local-fontstyles']) === recent, '最近外观配置发生改变');
        results.push({ scope: collapsed ? '光标所在段落' : '选中文字', color: firstColor, toggle: '应用→清除→应用', helperPreserved: true });
    }
    select(false);
    press(true);
    await sleep(600);
    const buttons = [...document.querySelectorAll('.protyle-util:not(.fn__none) .custom-color-btn')];
    results.push({ appearancePanelCustomButtons: buttons.map(b => ({ text: b.textContent, color: b.style.color })) });
    return results;
})();
