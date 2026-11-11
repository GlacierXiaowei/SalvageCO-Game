type LockableCanvas = HTMLCanvasElement & { dataset: DOMStringMap };
type ClickSource = Pick<Document, 'addEventListener' | 'removeEventListener'>;

/**
 * 引擎 0.4.19 以默认选项请求 Pointer Lock。Windows 上 Chromium 的光标回中会被计入
 * movementX/Y，实体鼠标视角因此突跳（docs/feedback.md，2026-11-10）。
 * 这里只把请求选项换成原始输入；何时锁定、何时释放仍由引擎输入后端决定。
 * 画布可能被引擎替换，所以在点击到达引擎监听器之前按需包装当前画布。
 */
export function preferRawMouseLock(doc: ClickSource): () => void {
  const wrapped = new Set<LockableCanvas>();
  const wrap = (canvas: LockableCanvas) => {
    const native = canvas.requestPointerLock;
    canvas.requestPointerLock = function (this: LockableCanvas) {
      const fallback = () => { this.dataset.mouseLock = 'adjusted'; return native.call(this); };
      const raw = native.call(this, { unadjustedMovement: true }) as Promise<void> | undefined;
      this.dataset.mouseLock = 'raw';
      // 不支持原始输入的浏览器以 NotSupportedError 拒绝；其余失败照常交给引擎上报。
      return raw?.catch((cause: unknown) => {
        if ((cause as { name?: string } | null)?.name !== 'NotSupportedError') throw cause;
        return fallback();
      });
    } as typeof native;
    wrapped.add(canvas);
  };
  const onClick = (event: Event) => {
    const target = event.target as Partial<LockableCanvas> | null;
    if (target?.tagName !== 'CANVAS' || typeof target.requestPointerLock !== 'function') return;
    if (!wrapped.has(target as LockableCanvas)) wrap(target as LockableCanvas);
  };
  doc.addEventListener('click', onClick, true);
  return () => {
    doc.removeEventListener('click', onClick, true);
    // 删除实例属性即恢复原型上的原生方法。
    for (const canvas of wrapped) delete (canvas as { requestPointerLock?: unknown }).requestPointerLock;
    wrapped.clear();
  };
}
