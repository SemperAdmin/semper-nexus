/**
 * HTML parsing and querying for the fetch scripts.
 *
 * The scripts used cheerio for this. cheerio 1.2.0 (the latest release when
 * this was written) pins major versions of parse5 and domutils that carry
 * high-severity advisories, and it does not run on the patched majors. This
 * module uses the patched packages directly:
 *
 *   parse5 + parse5-htmlparser2-tree-adapter   the WHATWG HTML parser
 *   css-select                                 CSS selector matching
 *   domutils                                   text extraction
 *
 * It keeps the jQuery-style calls the scripts already make, and only those:
 *
 *   const $ = load(html);
 *   $('table tbody tr').each((index, tr) => {
 *     const cells = $(tr).find('td');
 *     cells.eq(0).text();
 *     $(tr).find('a[href]').first().attr('href');
 *   });
 *
 * Callbacks receive (index, element), as in jQuery and cheerio, not
 * (element, index) as Array methods do. A method that is not listed in the
 * Selection class below does not exist here; add it with a test in
 * test/html-query.test.mjs rather than reaching for cheerio again.
 *
 * Parsing follows the HTML standard the way a browser does. In particular a
 * table whose rows are written without <tbody> still gets one, and several
 * scripts select "tbody tr" on such pages.
 */

import { parse } from 'parse5';
import { adapter } from 'parse5-htmlparser2-tree-adapter';
import { compile, selectAll } from 'css-select';
import { textContent } from 'domutils';

const isElement = node => adapter.isElementNode(node);
const isNode = value => typeof value === 'object' && value !== null && typeof value.type === 'string';
const elementChildren = node => (node.children || []).filter(isElement);
const unique = nodes => (nodes.length > 1 ? Array.from(new Set(nodes)) : nodes);

// A selector that starts with a sibling combinator is matched from the
// elements themselves; any other selector is matched below them.
const STARTS_WITH_SIBLING = /^\s*[+~]/;

/** An ordered, array-like list of nodes (or of values, after map). */
class Selection {
  constructor(items) {
    this.length = items.length;
    for (let index = 0; index < items.length; index++) {
      this[index] = items[index];
    }
  }

  toArray() {
    return Array.prototype.slice.call(this);
  }

  /** With no argument, the plain array. With an index, that one item. */
  get(index) {
    if (index === undefined || index === null) { return this.toArray(); }
    return this[index < 0 ? this.length + index : index];
  }

  /** Calls fn(index, element) for each item. Returning false stops the loop. */
  each(fn) {
    for (let index = 0; index < this.length; index++) {
      if (fn.call(this[index], index, this[index]) === false) { break; }
    }
    return this;
  }

  /** Collects fn(index, element) results. null and undefined are dropped. */
  map(fn) {
    let values = [];
    for (let index = 0; index < this.length; index++) {
      const value = fn.call(this[index], index, this[index]);
      if (value !== null && value !== undefined) {
        values = values.concat(value);
      }
    }
    return new Selection(values);
  }

  /** Keeps the items for which fn(index, element) is truthy. */
  filter(fn) {
    if (typeof fn !== 'function') {
      throw new TypeError('filter expects a function');
    }
    return new Selection(this.toArray().filter((item, index) => fn.call(item, index, item)));
  }

  slice(start, end) {
    return new Selection(Array.prototype.slice.call(this, start, end));
  }

  first() {
    return this.length > 1 ? new Selection([this[0]]) : this;
  }

  eq(index) {
    let position = Number(index);
    if (position === 0 && this.length <= 1) { return this; }
    if (position < 0) { position = this.length + position; }
    const item = this[position];
    return new Selection(item === undefined ? [] : [item]);
  }

  /** Descendants of these elements that match the selector, in document order. */
  find(selector) {
    if (!selector) { return new Selection([]); }
    const context = this.toArray();
    const searchFrom = STARTS_WITH_SIBLING.test(selector)
      ? context
      : unique(context.flatMap(elementChildren));
    return new Selection(selectAll(selector, searchFrom, { context }));
  }

  /** Direct child elements, optionally only those matching the selector. */
  children(selector) {
    let matched = this.toArray().flatMap(elementChildren);
    if (selector) {
      matched = matched.filter(compile(selector));
    }
    return new Selection(this.length > 1 ? unique(matched) : matched);
  }

  /** The text of every item and its descendants, joined, entities decoded. */
  text() {
    let result = '';
    for (let index = 0; index < this.length; index++) {
      result += textContent(this[index]);
    }
    return result;
  }

  /** The named attribute of the first item, or undefined. */
  attr(name) {
    const element = this[0];
    if (!element || !isElement(element) || !element.attribs) { return undefined; }
    return Object.hasOwn(element.attribs, name) ? element.attribs[name] : undefined;
  }
}

/**
 * Parse an HTML document and return its query function.
 *
 * $('selector') searches the whole document. $(element) and $([elements])
 * wrap nodes so the Selection methods can be used on them. $() with nothing
 * returns an empty Selection. Any other argument is a programming error and
 * throws.
 */
export function load(html) {
  const root = new Selection([parse(html, { treeAdapter: adapter })]);

  return function $(input) {
    if (input instanceof Selection) { return input; }
    if (!input) { return new Selection([]); }
    if (typeof input === 'string') { return root.find(input); }
    if (isNode(input)) { return new Selection([input]); }
    if (Array.isArray(input)) { return new Selection(input); }
    throw new Error('Unexpected type of selector');
  };
}
