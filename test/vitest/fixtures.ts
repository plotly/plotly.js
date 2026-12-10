import { test as base } from 'vitest';
import Plotly from '../../lib/index';
import type { GraphDiv } from '../../src/types';

/** Vitest `test` with a `gd` fixture: an empty graph div that the fixture purges and removes after the test */
export const test = base.extend<{ gd: GraphDiv }>({
    // biome-ignore lint/correctness/noEmptyPattern: Vitest reads the fixture dependencies from this pattern
    gd: async ({}, use) => {
        const gd = document.createElement('div') as GraphDiv;
        gd.id = 'graph';
        // Keep the plot at the top-left corner, so that pixel positions do not depend on the page
        gd.style.position = 'fixed';
        gd.style.left = '0';
        gd.style.top = '0';
        document.body.appendChild(gd);

        await use(gd);

        Plotly.purge(gd);
        gd.remove();
    }
});
