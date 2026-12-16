import { Drawer } from 'antd';
import type { ReactNode } from 'react';
import { containDialogTabFocus } from './focusManagement.js';

export interface ControlDrawerProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly children: ReactNode;
}

export function ControlDrawer({ open, onClose, children }: ControlDrawerProps) {
  return (
    <Drawer
      title="Lighting controls"
      open={open}
      onClose={onClose}
      placement="right"
      size={380}
      classNames={{ section: 'glass-drawer-section', body: 'control-scroll' }}
      onKeyDown={containDialogTabFocus}
    >
      {children}
    </Drawer>
  );
}
