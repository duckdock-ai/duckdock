import { Component, type ReactNode } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';

interface Words { title: string; about: string; again: string }
interface Props { words: Words; children: ReactNode }
interface Fallen { error: Error | null }

export class ScreenGuard extends Component<Props, Fallen> {
  override state: Fallen = { error: null };
  static getDerivedStateFromError(error: Error): Fallen { return { error }; }
  override render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const { words } = this.props;
    return (
      <div className="screen-fallen" role="alert">
        <Text weight="semibold">{words.title}</Text>
        <Text type="supporting" color="secondary">{words.about}</Text>
        <code>{error.message}</code>
        <Button size="sm" label={words.again} onClick={() => this.setState({ error: null })} />
      </div>
    );
  }
}
