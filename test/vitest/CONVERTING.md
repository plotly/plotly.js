# Converting Jasmine specs to Vitest

This guide explains how to move a spec from `test/jasmine/tests/` to `test/vitest/`.

A conversion is a rewrite, not a translation. Write the test the way Vitest intends. Do not copy a Jasmine pattern only because the old spec used it.

## Principles

- Use the built-in Vitest API first. Add a custom matcher or helper only when no built-in fits.
- Use the stock Vitest setup. Do not add a Vite plugin or a global setup file to make one spec work. If a spec seems to need one, ask a maintainer first.
- Remove scaffolding that only Jasmine needed: `done` callbacks, fixed waits, manual setup and teardown
- For each assertion, ask whether it states behavior or only encodes timing or helper plumbing. Keep the behavior and drop the rest.
- Assert on outcomes, not on timing. Never count animation frames or wait a fixed number of milliseconds.
- Use modern syntax: `const` and `let`, arrow functions, destructuring, and `async`/`await`
- Give every test a unique, readable name
- Keep the coverage. Each converted test must still fail when the code under test breaks.
- Do not add new tests during a conversion. A conversion moves the existing coverage, and a new test belongs in a separate change.

## Files

- Name the file `<name>.test.ts` and put it in `test/vitest/`. Vitest collects only `test/vitest/**/*.test.{js,ts}`.
- If an area is too large for one file, put its files in `test/vitest/<area>/`. Name each file after the behavior that it tests, not after the Jasmine file. For example, the 3D scene tests go in `test/vitest/gl3d/`, and the scroll zoom tests are in `scroll_zoom.test.ts`.
- Import source modules from `src/` or `lib/` directly. The Vite plugins in `vitest.config.mts` convert the CommonJS files to ESM.
- Import the `test` function from `./fixtures` (`../fixtures` in an area folder) when a test needs a graph div. Import `test` from `vitest` for the other tests.
- Do not import from `test/jasmine/assets/create_graph_div` or `destroy_graph_div`. The `gd` fixture replaces them.

## Setup that every spec gets

`vitest.config.mts` applies these to every spec. Do not repeat them in a spec.

| Setting                                | Effect                                                                         | Jasmine equivalent                        |
| -------------------------------------- | ------------------------------------------------------------------------------ | ----------------------------------------- |
| `setupFiles: ['test/strict-d3.js']`    | Plotly throws when it writes an invalid attribute or style value through d3    | `require('../../strict-d3')` in each spec |
| `restoreMocks: true`                   | Vitest restores every `vi.spyOn` spy to the original function before each test | `afterEach` cleanup, or none              |
| Chromium flags and a 1035×800 viewport | Same browser setup as the Karma `_Chrome` launcher                             | `karma.conf.js`                           |

## The graph div fixture

The `gd` fixture creates an empty graph div at the top-left corner of the page. After the test, the fixture purges the plot and removes the div.

```ts
import { expect } from 'vitest';
import Plotly from '../../lib/index';
import { test } from './fixtures';

test('draws one bar per point', async ({ gd }) => {
    await Plotly.newPlot(gd, [{ type: 'bar', y: [1, 2, 3] }]);
    expect(gd.querySelectorAll('.point')).toHaveLength(3);
});
```

The fixture types `gd` as `GraphDiv` from `src/types`. Internal fields such as `_fullLayout` and `calcdata` are optional in that type, so read them with optional chaining: `gd._fullLayout?.xaxis?.range`.

## API mapping

### Structure and async

| Jasmine                                                            | Vitest                                                     |
| ------------------------------------------------------------------ | ---------------------------------------------------------- |
| `it('...', function(done) { ... .then(done, done.fail); })`        | `test('...', async ({ gd }) => { await ...; })`            |
| `.then(function() { ... })` chains                                 | Sequential `await` statements                              |
| `.catch(failTest)`                                                 | Delete it. A rejected promise fails the test.              |
| `fail('message')`                                                  | `expect.unreachable('message')`, or `throw new Error(...)` |
| `beforeEach(gd = createGraphDiv())` / `afterEach(destroyGraphDiv)` | The `gd` fixture                                           |
| A `for` loop that creates `it` blocks                              | `test.for(cases)('name $field', (testCase) => { ... })`    |
| `fdescribe`, `fit`                                                 | `describe.only`, `test.only`                               |
| `xdescribe`, `xit`                                                 | `describe.skip`, `test.skip`                               |

### Spies

| Jasmine                               | Vitest                                                                                                                                   |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `spyOn(obj, 'fn')`                    | `vi.spyOn(obj, 'fn').mockImplementation(() => {})`. A Jasmine spy replaces the function by default, but a Vitest spy calls the original. |
| `spyOn(obj, 'fn').and.callThrough()`  | `vi.spyOn(obj, 'fn')`                                                                                                                    |
| `spyOn(obj, 'fn').and.callFake(f)`    | `vi.spyOn(obj, 'fn').mockImplementation(f)`                                                                                              |
| `spyOn(obj, 'fn').and.returnValue(v)` | `vi.spyOn(obj, 'fn').mockReturnValue(v)`                                                                                                 |
| `jasmine.createSpy()`                 | `vi.fn()`                                                                                                                                |
| `spy.calls.count()`                   | `expect(spy).toHaveBeenCalledTimes(n)`                                                                                                   |
| `spy.calls.argsFor(i)`                | `expect(spy).toHaveBeenNthCalledWith(i + 1, ...)`, or `spy.mock.calls[i]`                                                                |
| `spy.calls.allArgs()`                 | `spy.mock.calls`                                                                                                                         |
| `spy.calls.reset()`                   | `spy.mockClear()`                                                                                                                        |

To compare the order of calls across several spies, read `spy.mock.invocationCallOrder`. See `spyOnTransitions` in `transition.test.ts`.

### Asymmetric matchers

| Jasmine                           | Vitest                           |
| --------------------------------- | -------------------------------- |
| `jasmine.any(Function)`           | `expect.any(Function)`           |
| `jasmine.objectContaining({...})` | `expect.objectContaining({...})` |
| `jasmine.arrayContaining([...])`  | `expect.arrayContaining([...])`  |

### Custom matchers

Do not port the matchers in `test/jasmine/assets/custom_matchers.js`. Use the built-in replacement.

| Jasmine                                         | Vitest                                                                                                                                  |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `toBeCloseToArray(e, p)`                        | `toEqual(e.map((v) => expect.closeTo(v, p)))`                                                                                           |
| `toBeCloseTo2DArray(e, p)`                      | `toEqual(e.map((row) => row.map((v) => expect.closeTo(v, p))))`                                                                         |
| `toBeClassed(names)`                            | `toHaveClass(...names, { exact: true })`                                                                                                |
| `toLooseDeepEqual(e)`                           | `toEqual(e)`. `toEqual` treats a sparse array hole as `undefined`.                                                                      |
| `toBeWithin(e, tol)`, `toBeWithinArray(e, tol)` | No built-in takes an absolute tolerance. Use `expect(Math.abs(a - e)).toBeLessThan(tol)`, or add a matcher when several specs need one. |

`expect.closeTo(v, p)` uses the same tolerance as the Jasmine matcher: `10^-p / 2`, with a default `p` of 2.

> CAUTION: The Jasmine matchers treat any two non-numeric values as equal, because the global `isNaN` coerces its argument. For example, `'rgb(1,2,3)'` matches `'rgb(9,9,9)'`. A converted assertion compares those values for real. If it fails, inspect the expected value before you loosen the test. The old assertion probably never checked it.

## Remove Jasmine scaffolding

### Fixed waits

Replace `delay(ms)` and `setTimeout` waits with a wait for the condition itself:

```ts
// Jasmine
.then(delay(100))
.then(function() { expect(spy.calls.count()).toBe(2); })

// Vitest
await expect.poll(() => spy.mock.calls.length).toBe(2);
```

`expect.poll` retries until the assertion passes or the timeout expires. Use the assertion that defines "done", not a number of milliseconds.

### Timing-dependent counts

Do not count calls that run once per animation frame, such as `Axes.drawOne` during a transition. The count changes with machine speed. Assert on the calls that mark the start and the end of the work instead.

If two events can finish in either order, assert only on the order that the code guarantees. Compare the rest with `expect.arrayContaining`.

### Fake timers

Do not use `vi.useFakeTimers()` for transitions or animations. d3 keeps its own reference to `requestAnimationFrame`, so fake timers do not control it, and the test hangs.

### DOM queries

Use the DOM API, not d3, to read the result:

```ts
// Jasmine
expect(d3Select(gd).selectAll('.xerror').size()).toBe(3);

// Vitest
expect(gd.querySelectorAll('.xerror')).toHaveLength(3);
```

### Field-by-field checks

Replace loops of `toBe` assertions with one `toEqual` on the whole structure. A failure then shows one diff with only the wrong values. To keep the diff short, drop the fields that the test does not check. See `errorBarEnds` in `errorbars.test.ts`.

### Large objects in failure output

A failure diff prints every argument in full. Replace the graph div with a short placeholder before you compare call arguments. Otherwise one failure prints thousands of lines. See `GD` in `transition.test.ts`.

## TypeScript

- Use the types in `src/types` before you write a local type. Reach a nested type through an indexed access, such as `NonNullable<LayoutAxis['side']>`.
- Put `import type` on its own line. Do not mix type and value imports in one statement.
- `src/plots/plots.js` adds its methods to an empty exports object, so TypeScript sees none of them. Spy on them with `vi.spyOn(Plots as any, 'name')`, and keep the comment that explains the cast.
- `@plotly/d3` has no types. Use the DOM API where possible.

## Interaction helpers

Many specs use `mouseEvent`, `click`, `drag` and `hover` from `test/jasmine/assets/`. Those helpers dispatch synthetic events at pixel positions and do not depend on Jasmine. Import them from `test/jasmine/assets/` until they move to a shared folder.

## Tags

Karma selects specs by tags in the test name: `@gl`, `@noCI` and `@flaky`. Vitest has no equivalent configuration yet.

- Do not port the `@flaky` tag. Find the cause of the flakiness and remove the cause.
- Before you port a `@gl` or `@noCI` spec, ask the maintainers how the Vitest CI job will run it

## Verify the conversion

Do all of these steps before you commit:

1. Run the spec: `npm run test-vitest run test/vitest/<name>.test.ts`
2. Run the type check: `npm run typecheck`
3. Format and lint the new file: `npx @biomejs/biome check --write test/vitest/<name>.test.ts`
4. Run the spec 20 times in a row. Run it 100 times or more if the Jasmine version was flaky.
5. Do a mutation check. Change one expected value or break the code under test, and make sure that the test fails. Then undo the change.
6. Compare the test names with the Jasmine spec. Every Jasmine test must have a Vitest equivalent, or a reason for its removal in the commit message.

This shell loop runs a spec 20 times and counts the results:

```bash
for i in $(seq 1 20); do npm run test-vitest run test/vitest/<name>.test.ts 2>&1 | grep "Tests "; done | sort | uniq -c
```

If you pass a Vitest option, put `--` before the arguments. Without `--`, npm can read an option as its own setting and not send the option to Vitest. The run then ignores the option and gives no error. This command opens a visible browser and runs one test:

```bash
npm run test-vitest -- test/vitest/<name>.test.ts --browser.headless=false -t "<test name>"
```

## Remove the Jasmine copy

If the Vitest spec replaces a flaky Jasmine spec, delete the Jasmine spec in the same commit. If the Jasmine spec is stable, keep it.

## Examples

| File                      | Shows                                                                                                 |
| ------------------------- | ----------------------------------------------------------------------------------------------------- |
| `is_plain_object.test.ts` | `test.for` with named cases                                                                           |
| `errorbars.test.ts`       | The `gd` fixture, DOM queries, `expect.closeTo`, one `toEqual` per step                               |
| `transition.test.ts`      | Call-order checks across spies, `expect.poll` in place of fixed waits, a race that has no fixed order |
