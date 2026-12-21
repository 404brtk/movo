import { REDUCED_MOTION } from "../components/motion";
import type { Locale } from "../i18n/en";

type Point = [number, number];

type ElementType<T extends Element> = abstract new () => T;

function expectElement<T extends Element>(
  found: Element | null,
  type: ElementType<T>,
  name: string,
): T {
  if (!(found instanceof type)) throw new Error(`Expected ${type.name} for ${name}`);
  return found;
}

function $(id: string): HTMLElement;
function $<T extends Element>(id: string, type: ElementType<T>): T;
function $(id: string, type: ElementType<Element> = HTMLElement) {
  return expectElement(document.getElementById(id), type, `#${id}`);
}

function one(query: string, root?: ParentNode): HTMLElement;
function one<T extends Element>(query: string, root: ParentNode, type: ElementType<T>): T;
function one(query: string, root: ParentNode = document, type: ElementType<Element> = HTMLElement) {
  return expectElement(root.querySelector(query), type, query);
}

function find(query: string, root?: ParentNode): HTMLElement | undefined;
function find<T extends Element>(
  query: string,
  root: ParentNode,
  type: ElementType<T>,
): T | undefined;
function find(
  query: string,
  root: ParentNode = document,
  type: ElementType<Element> = HTMLElement,
) {
  const found = root.querySelector(query);
  return found ? expectElement(found, type, query) : undefined;
}

function all(query: string, root?: ParentNode): HTMLElement[];
function all<T extends Element>(query: string, root: ParentNode, type: ElementType<T>): T[];
function all(query: string, root: ParentNode = document, type: ElementType<Element> = HTMLElement) {
  return [...root.querySelectorAll(query)].map((found) => expectElement(found, type, query));
}

function item<T>(list: readonly T[], index: number): T {
  const found = list[index];
  if (found === undefined) throw new RangeError(`No item at ${index} of ${list.length}`);
  return found;
}

function context2d(canvas: HTMLCanvasElement) {
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas 2D is unavailable");
  return context;
}

const graphemes = (text: string) =>
  Array.from(new Intl.Segmenter().segment(text), ({ segment }) => segment);

const last = <T>(list: readonly T[]) => item(list, list.length - 1);

const { sin, cos, PI, min, max, abs, round, atan2, exp, hypot, floor, sqrt } = Math;
const still = matchMedia(REDUCED_MOTION),
  rect = (element: Element) => element.getBoundingClientRect();
const fix = (n: number) => String(round(n * 10) / 10),
  mix = (a: number, b: number, t: number) => a + (b - a) * t,
  clamp = (v: number, a: number, b: number) => max(a, min(b, v));
const rand = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const rubber = (over: number, room: number) => (over * room * 0.55) / (room + 0.55 * abs(over));
const locale: Locale = document.documentElement.lang === "pl" ? "pl" : "en";
const svg = (w: number, h: number, inner: string, more = "") =>
  `<svg viewBox="0 0 ${fix(w)} ${fix(h)}" fill="none" stroke="var(--line)" stroke-linecap="round" stroke-linejoin="round" ${more}>${inner}</svg>`;

export type { Point };
export {
  $,
  PI,
  abs,
  all,
  atan2,
  clamp,
  context2d,
  cos,
  exp,
  find,
  fix,
  floor,
  graphemes,
  hypot,
  item,
  last,
  locale,
  max,
  min,
  mix,
  one,
  rand,
  rect,
  round,
  rubber,
  sin,
  sqrt,
  still,
  svg,
};
