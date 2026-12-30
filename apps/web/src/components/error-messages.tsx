'use client';

import { createContext, useContext, type ReactNode } from 'react';

/**
 * The error page's three strings, handed down from the server layout. Pages are otherwise
 * translated on the server, so this replaces the next-intl client library (about 13 KB
 * compressed on every page) for the one client component that needs text.
 */
export interface ErrorMessages { title: string; body: string; retry: string }

const Ctx = createContext<ErrorMessages>({ title: 'Something went wrong', body: '', retry: 'Try again' });

export function ErrorMessagesProvider({ messages, children }: { messages: ErrorMessages; children: ReactNode }) {
  return <Ctx.Provider value={messages}>{children}</Ctx.Provider>;
}

export const useErrorMessages = () => useContext(Ctx);
