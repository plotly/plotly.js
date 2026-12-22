import { describe, expect, test } from 'vitest';
import Lib from '../../src/lib';

const { isPlainObject } = Lib;

class A {}

const plainObjects = [
    { name: 'an empty object', value: {} },
    { name: 'an object with keys', value: { a: 'A', B: 'b' } }
];

const otherValues = [
    { name: 'a class', value: A },
    { name: 'a class instance', value: new A() },
    { name: 'document', value: document },
    { name: 'window', value: window },
    { name: 'null', value: null },
    { name: 'undefined', value: undefined },
    { name: 'an empty array', value: [] },
    { name: 'a typed array', value: new Float32Array(1) },
    { name: 'a string', value: 'string' },
    { name: 'true', value: true },
    { name: 'false', value: false },
    { name: 'NaN', value: NaN },
    { name: 'Infinity', value: Infinity },
    { name: 'a regular expression literal', value: /foo/ },
    { name: 'a newline string', value: '\n' },
    { name: 'a sparse array', value: new Array(10) },
    { name: 'a date', value: new Date() },
    { name: 'a RegExp object', value: new RegExp('foo') },
    { name: 'a String object', value: new String('string') },
    { name: 'a DOM element', value: document.createElement('div') }
];

describe('isPlainObject', () => {
    test.for(plainObjects)('accepts $name', ({ value }) => {
        expect(isPlainObject(value)).toBe(true);
    });

    test.for(otherValues)('rejects $name', ({ value }) => {
        expect(isPlainObject(value)).toBe(false);
    });
});
