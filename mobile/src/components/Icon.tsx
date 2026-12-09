import { Platform, Text, type StyleProp, type TextStyle } from 'react-native';
import { font } from '../theme';

/** Material Symbols ligature. The name is the icon, for example "kitchen". */
export function Icon({
  name,
  size = 22,
  color,
  filled = false,
  style,
}: {
  name: string;
  size?: number;
  color: string;
  filled?: boolean;
  style?: StyleProp<TextStyle>;
}) {
  return (
    <Text
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      selectable={false}
      style={[
        {
          color,
          fontFamily: filled ? font.iconFilled : font.icon,
          fontSize: size,
          lineHeight: size,
        },
        Platform.OS === 'web'
          ? ({ fontFeatureSettings: '"liga" 1, "calt" 1' } as TextStyle)
          : null,
        style,
      ]}
    >
      {name}
    </Text>
  );
}
