'use client';

import * as React from 'react';

import { Providers } from '@/components/providers';

export default function LandingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <Providers>{children}</Providers>;
}
