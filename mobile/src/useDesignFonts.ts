import { IBMPlexMono_500Medium } from '@expo-google-fonts/ibm-plex-mono/500Medium';
import { IBMPlexMono_600SemiBold } from '@expo-google-fonts/ibm-plex-mono/600SemiBold';
import { MaterialSymbols_400Regular } from '@expo-google-fonts/material-symbols/400Regular';
import { MaterialSymbols_400Regular_Filled } from '@expo-google-fonts/material-symbols/400Regular_Filled';
import { Outfit_600SemiBold } from '@expo-google-fonts/outfit/600SemiBold';
import { Outfit_700Bold } from '@expo-google-fonts/outfit/700Bold';
import { WorkSans_400Regular } from '@expo-google-fonts/work-sans/400Regular';
import { WorkSans_500Medium } from '@expo-google-fonts/work-sans/500Medium';
import { WorkSans_600SemiBold } from '@expo-google-fonts/work-sans/600SemiBold';
import { useFonts } from 'expo-font';
import { useEffect } from 'react';
import { Platform } from 'react-native';
import { colors, font } from './theme';

/** Outfit, Work Sans, IBM Plex Mono, and Material Symbols, bundled for Expo web and native. */
export function useDesignFonts(): [boolean, Error | null] {
  const loaded = useFonts({
    [font.display]: Outfit_600SemiBold,
    [font.displayBold]: Outfit_700Bold,
    [font.body]: WorkSans_400Regular,
    [font.bodyMedium]: WorkSans_500Medium,
    [font.label]: WorkSans_600SemiBold,
    [font.mono]: IBMPlexMono_500Medium,
    [font.monoBold]: IBMPlexMono_600SemiBold,
    [font.icon]: MaterialSymbols_400Regular,
    [font.iconFilled]: MaterialSymbols_400Regular_Filled,
  });

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    document.documentElement.style.backgroundColor = colors.surfaceContainer;
    document.body.style.backgroundColor = colors.surfaceContainer;
    document.body.style.margin = '0';
  }, []);

  return loaded;
}
