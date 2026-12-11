// SPDX-License-Identifier: GPL-3.0-or-later

export interface FrameOptions {
  /** Directory of the four SDK pages on the host's origin. Defaults to ./assets/. */
  baseUrl?: string | URL;
  /** Fixed for the lifetime of this frame. */
  locale?: 'en' | 'zh-CN';
  /** Maximum time to load the page and initialize the editor. Defaults to 30000. */
  timeoutMs?: number;
  /** Cancels a pending mount. Use dispose() after mounting. */
  signal?: AbortSignal;
}

export interface FrameHandle {
  readonly version: 1;
  readonly frame: HTMLIFrameElement;
  dispose(): void;
}

export interface PrintLayout {
  widthPt: number;
  /** Omit this property to fit the content to a single sheet. */
  heightPt?: number;
}

export interface PrintOptions {
  invalidFormula?: 'error' | 'literal';
  equationNumberOffset?: number;
  lineSpacing?: number;
  textColor?: string;
  background?: 'white' | 'transparent';
  paragraphSpacing?: 'document' | 'compact';
}

export interface Editor extends FrameHandle {
  load(nativeJson: string): void;
  save(): string;
  markSaved(snapshot: string): void;
  isDirty(): boolean;
  setWidth(points: number): void;
  settle(): Promise<void>;
  print(layout: PrintLayout, options?: PrintOptions): Promise<string>;
}

export interface FormulaOptions {
  display?: boolean;
  numbered?: boolean;
}

export interface FormulaEditor extends Editor {
  latex(source: string, options?: FormulaOptions): void;
  content(): { source: string; display: boolean; numbered: boolean };
  markSaved(snapshot?: string): void;
  commit(): void;
  focus(): void;
}

export interface RenderedFormula {
  readonly source: string;
  readonly display: boolean;
  readonly firstNumber: number;
  readonly containerWidthPx: number;
  readonly mathFont: string;
}

export interface LiveDocumentLayout {
  readonly root: HTMLElement;
  readonly formulas: ReadonlyMap<HTMLElement, RenderedFormula>;
  readonly equationNumberCount: number;
  readonly document: string;
  readonly latex: string;
}

export interface DocumentEditor extends Editor {
  text(paragraph: string): void;
  insertFormula(source: string, display?: boolean): void;
  exportLatex(): string;
  setEquationNumberOffset(offset: number | null): void;
  /** Read the editor's live DOM inside this callback, using each element's ownerDocument. */
  captureLayout<T>(capture: (layout: LiveDocumentLayout) => T | Promise<T>): Promise<T>;
}

export type FormulaInput = { nativeJson: string } | ({ latex: string } & FormulaOptions);

export interface RenderedPrintLayout {
  readonly root: HTMLElement;
  readonly page: HTMLElement;
  readonly widthPt: number;
  readonly heightPt: number;
  readonly formulas: readonly {
    element: HTMLElement;
    source: string;
    typesetSource: string;
    firstNumber: number;
  }[];
}

export interface PrintRenderer extends FrameHandle {
  formula(input: FormulaInput, layout: PrintLayout, options?: PrintOptions): Promise<string>;
  document(nativeJson: string, layout: PrintLayout, options?: PrintOptions): Promise<string>;
  /** The print iframe and its DOM are released when the callback finishes. */
  captureDocument<T>(nativeJson: string, layout: PrintLayout, options: PrintOptions,
    capture: (view: RenderedPrintLayout) => T | Promise<T>): Promise<T>;
}

export interface SvgRequest {
  latex: string;
  fontSizePt: number;
  display?: boolean;
  color?: string;
}

export interface SvgResult {
  svg: string;
  widthPt: number;
  heightPt: number;
  /** Distance in points from the baseline to the bottom of the SVG. */
  depthPt: number;
}

export interface SvgRenderer extends FrameHandle {
  formula(input: SvgRequest): Promise<SvgResult>;
}

export function mountDocumentEditor(container: HTMLElement, options?: FrameOptions): Promise<DocumentEditor>;
export function mountFormulaEditor(container: HTMLElement, options?: FrameOptions): Promise<FormulaEditor>;
export function createPrintRenderer(options?: FrameOptions): Promise<PrintRenderer>;
export function createSvgRenderer(options?: FrameOptions): Promise<SvgRenderer>;
