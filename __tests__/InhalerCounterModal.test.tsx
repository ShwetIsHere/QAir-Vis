import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { Text, TextInput, Alert } from 'react-native';
import InhalerCounterModal from '../src/components/InhalerCounterModal';

function containsText(
  app: ReactTestRenderer.ReactTestRenderer,
  expected: string,
) {
  return app.root.findAllByType(Text).some(node => {
    const children = node.props.children;
    const text = Array.isArray(children) ? children.join('') : String(children);
    return text.includes(expected);
  });
}

describe('InhalerCounterModal', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('renders remaining doses and total capacity', async () => {
    let app!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      app = ReactTestRenderer.create(
        <InhalerCounterModal
          visible={true}
          onClose={jest.fn()}
          count={{ remaining_doses: 21, total_doses: 30 }}
          onResetCounter={jest.fn()}
          onSetCustomTotal={jest.fn()}
        />,
      );
    });

    expect(containsText(app, '21')).toBe(true);
    expect(containsText(app, '/ 30')).toBe(true);
    expect(containsText(app, 'Reset Inhaler Counter')).toBe(true);
    expect(containsText(app, 'Set Custom Total Counter')).toBe(true);
  });

  test('calls onResetCounter when user confirms reset', async () => {
    const onReset = jest.fn().mockResolvedValue(undefined);
    jest.spyOn(Alert, 'alert').mockImplementation((title, msg, buttons) => {
      const resetBtn = buttons?.find(b => b.text === 'Reset to Full');
      resetBtn?.onPress?.();
    });

    let app!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      app = ReactTestRenderer.create(
        <InhalerCounterModal
          visible={true}
          onClose={jest.fn()}
          count={{ remaining_doses: 15, total_doses: 30 }}
          onResetCounter={onReset}
          onSetCustomTotal={jest.fn()}
        />,
      );
    });

    const resetButtons = app.root.findAll(
      node => node.props.accessibilityLabel === 'Reset counter',
    );
    expect(resetButtons.length).toBeGreaterThan(0);

    await ReactTestRenderer.act(async () => {
      resetButtons[0].props.onPress();
    });

    expect(Alert.alert).toHaveBeenCalled();
    expect(onReset).toHaveBeenCalled();
  });

  test('sets custom total capacity (e.g. 50)', async () => {
    const onSetCustomTotal = jest.fn().mockResolvedValue(undefined);

    let app!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      app = ReactTestRenderer.create(
        <InhalerCounterModal
          visible={true}
          onClose={jest.fn()}
          count={{ remaining_doses: 21, total_doses: 30 }}
          onResetCounter={jest.fn()}
          onSetCustomTotal={onSetCustomTotal}
        />,
      );
    });

    const input = app.root.findByType(TextInput);
    await ReactTestRenderer.act(async () => {
      input.props.onChangeText('50');
    });

    const setTotalButton = app.root.find(
      node => node.props.accessibilityLabel === 'Set custom total',
    );

    await ReactTestRenderer.act(async () => {
      setTotalButton.props.onPress();
    });

    expect(onSetCustomTotal).toHaveBeenCalledWith(50, true);
  });

  test('displays warning badge and message when doses < 10', async () => {
    let app!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      app = ReactTestRenderer.create(
        <InhalerCounterModal
          visible={true}
          onClose={jest.fn()}
          count={{ remaining_doses: 8, total_doses: 30 }}
          onResetCounter={jest.fn()}
          onSetCustomTotal={jest.fn()}
        />,
      );
    });

    expect(containsText(app, 'LOW')).toBe(true);
    expect(containsText(app, 'Only 8 triggers left. Refill inhaler again soon.')).toBe(true);
  });

  test('displays critical badge and strict warning message when doses < 5', async () => {
    let app!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      app = ReactTestRenderer.create(
        <InhalerCounterModal
          visible={true}
          onClose={jest.fn()}
          count={{ remaining_doses: 3, total_doses: 30 }}
          onResetCounter={jest.fn()}
          onSetCustomTotal={jest.fn()}
        />,
      );
    });

    expect(containsText(app, 'CRITICAL')).toBe(true);
    expect(containsText(app, 'Strict Warning: Only 3 triggers left! Refill pills immediately.')).toBe(true);
  });
});
