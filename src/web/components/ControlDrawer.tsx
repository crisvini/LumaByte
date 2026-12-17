import { Drawer } from 'antd';
import type { ReactNode } from 'react';
import { containDialogTabFocus } from './focusManagement.js';

export interface ControlDrawerProps {
  readonly open: boolean;
  readonly title?: string;
  readonly onClose: () => void;
  readonly children: ReactNode;
}

export function ControlDrawer({ open, title = 'Lighting controls', onClose, children }: ControlDrawerProps) {
  return (
    <Drawer
      title={title}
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
