// @vitest-environment jsdom
// A submenu (the account menu's Appearance) must not render inside its parent
// menu: the parent clips (overflow hidden) and its glass backdrop-filter makes
// it the containing block, so the submenu was cut off behind it.
import * as React from 'react';
import { describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { DropdownMenu, DropdownMenuContent, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger, DropdownMenuItem } from '@/components/ui/dropdown-menu';

describe('dropdown submenu', () => {
  it('renders outside its parent menu', async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    (globalThis as any).ResizeObserver ||= class { observe() {} unobserve() {} disconnect() {} };
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => { root.render(
      <DropdownMenu open>
        <DropdownMenuTrigger>Account</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuSub open>
            <DropdownMenuSubTrigger>Appearance</DropdownMenuSubTrigger>
            <DropdownMenuSubContent data-testid="sub"><DropdownMenuItem>Dark</DropdownMenuItem></DropdownMenuSubContent>
          </DropdownMenuSub>
        </DropdownMenuContent>
      </DropdownMenu>,
    ); });
    const sub = document.querySelector('[data-testid="sub"]');
    expect(sub).not.toBeNull();
    expect(sub!.closest('[data-slot="dropdown-menu-content"]')).toBeNull();
  });
});
