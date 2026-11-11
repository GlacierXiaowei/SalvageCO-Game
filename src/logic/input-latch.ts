/** 边沿输入锁存：渲染帧写入，固定步长消费后才清除，避免短按被后续渲染帧覆盖。纯 TS。 */
export interface EdgeLatch {
  /** 渲染帧调用：本帧是否出现按下边沿。已锁存的边沿不会被 false 覆盖。 */
  push(pressedThisFrame: boolean): void;
  /** 固定步长调用：返回是否有未消费的边沿，并清除。 */
  consume(): boolean;
  peek(): boolean;
}

export function createEdgeLatch(): EdgeLatch {
  let pending = false;
  return {
    push(p) { if (p) pending = true; },
    consume() { const v = pending; pending = false; return v; },
    peek: () => pending,
  };
}
