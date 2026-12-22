import type { GraphDiv } from '../../types/core/graph-div.internal';
import type { KeyboardModifierKeys } from '../../types/lib/common';

const NO_MODIFIERS: KeyboardModifierKeys = { shiftKey: false, ctrlKey: false, altKey: false };

const isEditable = (el: EventTarget | null): boolean =>
    !!el &&
    ((el as HTMLElement).isContentEditable ||
        ['INPUT', 'TEXTAREA', 'SELECT'].includes((el as HTMLElement).tagName));

export const update = (gd: GraphDiv, { shiftKey, ctrlKey, altKey }: Partial<KeyboardModifierKeys>): void => {
    if (!gd._fullLayout) return;

    const prev = gd._modifierKeys || NO_MODIFIERS;
    if (prev.shiftKey === !!shiftKey && prev.ctrlKey === !!ctrlKey && prev.altKey === !!altKey) return;
    gd._modifierKeys = { shiftKey: !!shiftKey, ctrlKey: !!ctrlKey, altKey: !!altKey };

    const modules = gd._fullLayout._basePlotModules ?? [];
    for (let i = 0; i < modules.length; i++) {
        if (modules[i].updateCursor) modules[i].updateCursor(gd);
    }
};

export const track = (gd: GraphDiv): void => {
    if (gd._untrackModifierKeys || gd._context?.staticPlot) return;

    const onKey = (e: KeyboardEvent) => {
        if (!isEditable(e.target)) update(gd, e);
    };
    const onBlur = () => update(gd, NO_MODIFIERS);

    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKey);
    window.addEventListener('blur', onBlur);

    gd._untrackModifierKeys = () => {
        window.removeEventListener('keydown', onKey);
        window.removeEventListener('keyup', onKey);
        window.removeEventListener('blur', onBlur);
        delete gd._untrackModifierKeys;
        delete gd._modifierKeys;
    };
};

export const untrack = (gd: GraphDiv): void => {
    if (gd._untrackModifierKeys) gd._untrackModifierKeys();
};
