// Tipos da "sala de parede" (parede compartilhada em tempo real).
// O transporte é separado da lógica: a sinalização (servidor) só apresenta os
// participantes; mídia e mudanças vão direto de um PC para o outro (P2P).

/** Mensagem trocada pelo servidor de sinalização. */
export interface SignalMsg {
  from: string;
  /** Destinatário; sem ele vai para todos da sala. */
  to?: string;
  kind: 'hello' | 'rtc' | 'end' | 'bye';
  data?: unknown;
}

export interface Signaling {
  send(msg: SignalMsg): void;
  /** Devolve a função que cancela a inscrição. */
  onMessage(cb: (msg: SignalMsg) => void): () => void;
  /** Chamado se a conexão com o servidor cair. */
  onClose(cb: () => void): void;
  close(): void;
}

/** Canal direto com outro participante (na prática, WebRTC DataChannel). */
export interface Link {
  readonly open: boolean;
  readonly closed: boolean;
  send(data: string | ArrayBuffer): Promise<void>;
  handleSignal(data: unknown): void;
  onopen?: () => void;
  onmessage?: (data: string | ArrayBuffer) => void;
  onclose?: () => void;
  close(): void;
}

export type LinkFactory = (peer: string, initiator: boolean, sendSignal: (data: unknown) => void) => Link;

export type CloseReason =
  | 'ended' // o dono encerrou a sala
  | 'left' // eu saí
  | 'host-left' // o dono saiu
  | 'host-lost' // o dono sumiu (sem resposta)
  | 'signal-lost'; // caiu o servidor antes de conectar ao dono
