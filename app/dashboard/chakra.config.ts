import { extendTheme, type ThemeConfig } from "@chakra-ui/react";

const config: ThemeConfig = {
  initialColorMode: "light",
  useSystemColorMode: false,
};

export const theme = extendTheme({
  config,
  radii: {
    sm: "4px",
    md: "6px",
    lg: "8px",
    xl: "12px",
  },
  shadows: {
    xs: "0 1px 2px 0 rgba(0, 0, 0, 0.05)",
    sm: "0 1px 3px 0 rgba(0, 0, 0, 0.1), 0 1px 2px -1px rgba(0, 0, 0, 0.1)",
    md: "0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -2px rgba(0, 0, 0, 0.1)",
    lg: "0 10px 15px -3px rgba(0, 0, 0, 0.1), 0 4px 6px -4px rgba(0, 0, 0, 0.1)",
    outline: "0 0 0 2px var(--ring)",
  },
  fonts: {
    heading: `Inter, Vazirmatn, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`,
    body: `Inter, Vazirmatn, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`,
  },
  colors: {
    "light-border": "#e4e4e7",
    primary: {
      50: "#eef2ff",
      100: "#e0e7ff",
      200: "#c7d2fe",
      300: "#a5b4fc",
      400: "#818cf8",
      500: "#18181b",
      600: "#27272a",
      700: "#3f3f46",
      800: "#18181b",
      900: "#09090b",
    },
    gray: {
      50: "#fafafa",
      100: "#f4f4f5",
      200: "#e4e4e7",
      300: "#d4d4d8",
      400: "#a1a1aa",
      500: "#71717a",
      600: "#52525b",
      700: "#27272a",
      750: "#18181b",
      800: "#111113",
      900: "#09090b",
    },
    zinc: {
      50: "#fafafa",
      100: "#f4f4f5",
      200: "#e4e4e7",
      300: "#d4d4d8",
      400: "#a1a1aa",
      500: "#71717a",
      600: "#52525b",
      700: "#3f3f46",
      800: "#27272a",
      900: "#18181b",
      950: "#09090b",
    },
  },
  semanticTokens: {
    colors: {
      "chakra-body-bg": { _light: "#ffffff", _dark: "#09090b" },
      "chakra-body-text": { _light: "#09090b", _dark: "#fafafa" },
      "chakra-border-color": { _light: "#e4e4e7", _dark: "#27272a" },
      "chakra-subtle-bg": { _light: "#f4f4f5", _dark: "#18181b" },
      "chakra-subtle-text": { _light: "#71717a", _dark: "#a1a1aa" },
    },
  },
  styles: {
    global: (props: { colorMode: string }) => ({
      body: {
        bg: props.colorMode === "dark" ? "#09090b" : "#ffffff",
        color: props.colorMode === "dark" ? "#fafafa" : "#09090b",
        fontFeatureSettings: '"rlig" 1, "calt" 1',
        WebkitFontSmoothing: "antialiased",
        MozOsxFontSmoothing: "grayscale",
      },
      "*::selection": {
        bg: props.colorMode === "dark" ? "rgba(250, 250, 250, 0.16)" : "rgba(24, 24, 27, 0.12)",
      },
    }),
  },
  components: {
    Heading: {
      baseStyle: {
        letterSpacing: "-0.025em",
        fontWeight: "600",
      },
    },
    Button: {
      baseStyle: {
        borderRadius: "md",
        fontWeight: "500",
        transitionProperty: "background-color, border-color, color, box-shadow, opacity",
        transitionDuration: "150ms",
        _focusVisible: {
          boxShadow: "0 0 0 2px var(--background), 0 0 0 4px var(--ring)",
        },
      },
      variants: {
        solid: (props: { colorScheme?: string }) => {
          if (!props.colorScheme || props.colorScheme === "primary" || props.colorScheme === "gray") {
            return {
              boxShadow: "xs",
              _light: {
                bg: "#18181b",
                color: "#fafafa",
                _hover: {
                  bg: "#27272a",
                  _disabled: { bg: "#18181b" },
                },
                _active: { bg: "#3f3f46" },
              },
              _dark: {
                bg: "#fafafa",
                color: "#09090b",
                _hover: {
                  bg: "#e4e4e7",
                  _disabled: { bg: "#fafafa" },
                },
                _active: { bg: "#d4d4d8" },
              },
            };
          }
          return {
            boxShadow: "xs",
          };
        },
        outline: {
          borderWidth: "1px",
          boxShadow: "xs",
          _light: {
            borderColor: "#d4d4d8",
            bg: "#ffffff",
            color: "#09090b",
            _hover: { bg: "#f4f4f5" },
            _active: { bg: "#e4e4e7" },
          },
          _dark: {
            borderColor: "#3f3f46",
            bg: "#111113",
            color: "#fafafa",
            _hover: { bg: "#18181b" },
            _active: { bg: "#27272a" },
          },
        },
        ghost: {
          _light: {
            color: "#09090b",
            _hover: { bg: "#f4f4f5" },
            _active: { bg: "#e4e4e7" },
          },
          _dark: {
            color: "#fafafa",
            _hover: { bg: "#18181b" },
            _active: { bg: "#27272a" },
          },
        },
      },
    },
    Badge: {
      baseStyle: {
        borderRadius: "md",
        fontWeight: "500",
        fontSize: "11px",
        letterSpacing: "0.01em",
        px: 2,
        py: 0.5,
        textTransform: "none",
      },
    },
    Alert: {
      baseStyle: {
        container: {
          borderRadius: "lg",
          borderWidth: "1px",
          fontSize: "sm",
          _light: {
            borderColor: "#e4e4e7",
          },
          _dark: {
            borderColor: "#27272a",
          },
        },
      },
    },
    Modal: {
      baseStyle: {
        overlay: {
          bg: "blackAlpha.600",
          backdropFilter: "blur(4px)",
        },
        dialog: {
          borderRadius: "xl",
          borderWidth: "1px",
          boxShadow: "lg",
          _light: {
            bg: "#ffffff",
            borderColor: "#e4e4e7",
          },
          _dark: {
            bg: "#09090b",
            borderColor: "#27272a",
          },
        },
        header: {
          fontWeight: "600",
          letterSpacing: "-0.025em",
        },
      },
    },
    Popover: {
      baseStyle: {
        content: {
          borderRadius: "lg",
          borderWidth: "1px",
          boxShadow: "md",
          _light: {
            bg: "#ffffff",
            borderColor: "#e4e4e7",
          },
          _dark: {
            bg: "#09090b",
            borderColor: "#27272a",
          },
        },
      },
    },
    Menu: {
      baseStyle: {
        list: {
          borderRadius: "lg",
          borderWidth: "1px",
          boxShadow: "md",
          p: 1,
          _light: {
            bg: "#ffffff",
            borderColor: "#e4e4e7",
          },
          _dark: {
            bg: "#09090b",
            borderColor: "#27272a",
          },
        },
        item: {
          borderRadius: "md",
          fontSize: "sm",
          _light: {
            _hover: { bg: "#f4f4f5" },
            _focus: { bg: "#f4f4f5" },
          },
          _dark: {
            bg: "transparent",
            _hover: { bg: "#18181b" },
            _focus: { bg: "#18181b" },
          },
        },
      },
    },
    Tooltip: {
      baseStyle: {
        borderRadius: "md",
        fontSize: "xs",
        fontWeight: "500",
        px: 2.5,
        py: 1,
        _light: {
          bg: "#18181b",
          color: "#fafafa",
        },
        _dark: {
          bg: "#fafafa",
          color: "#18181b",
        },
      },
    },
    Tabs: {
      baseStyle: {
        tab: {
          fontWeight: "500",
          fontSize: "sm",
          borderRadius: "md",
        },
      },
    },
    Select: {
      baseStyle: {
        field: {
          borderRadius: "md",
          borderWidth: "1px",
          boxShadow: "xs",
          _light: {
            borderColor: "#e4e4e7",
            bg: "#ffffff",
          },
          _dark: {
            borderColor: "#27272a",
            bg: "#09090b",
          },
          _focusVisible: {
            boxShadow: "0 0 0 2px var(--background), 0 0 0 4px var(--ring)",
            borderColor: "var(--ring)",
          },
        },
      },
    },
    Textarea: {
      baseStyle: {
        borderRadius: "md",
        borderWidth: "1px",
        boxShadow: "xs",
        _light: {
          borderColor: "#e4e4e7",
          bg: "#ffffff",
        },
        _dark: {
          borderColor: "#27272a",
          bg: "#09090b",
        },
        _focusVisible: {
          boxShadow: "0 0 0 2px var(--background), 0 0 0 4px var(--ring)",
          borderColor: "var(--ring)",
        },
      },
    },
    FormHelperText: {
      baseStyle: {
        fontSize: "xs",
        _light: { color: "#71717a" },
        _dark: { color: "#a1a1aa" },
      },
    },
    FormLabel: {
      baseStyle: {
        fontSize: "sm",
        fontWeight: "500",
        mb: "1.5",
        _light: { color: "#09090b" },
        _dark: { color: "#fafafa" },
      },
    },
    Input: {
      baseStyle: {
        addon: {
          borderRadius: "md",
          _light: {
            borderColor: "#e4e4e7",
            bg: "#f4f4f5",
            color: "#71717a",
          },
          _dark: {
            borderColor: "#27272a",
            bg: "#18181b",
            color: "#a1a1aa",
          },
        },
        field: {
          borderRadius: "md",
          borderWidth: "1px",
          boxShadow: "xs",
          _focusVisible: {
            boxShadow: "0 0 0 2px var(--background), 0 0 0 4px var(--ring)",
            borderColor: "var(--ring)",
          },
          _light: {
            borderColor: "#e4e4e7",
            bg: "#ffffff",
            _placeholder: { color: "#71717a" },
          },
          _dark: {
            borderColor: "#27272a",
            bg: "#09090b",
            _disabled: {
              color: "#71717a",
              borderColor: "#27272a",
            },
            _placeholder: {
              color: "#71717a",
            },
          },
        },
      },
    },
    Table: {
      baseStyle: {
        table: {
          borderCollapse: "separate",
          borderSpacing: 0,
        },
        thead: {
          borderBottomColor: "light-border",
        },
        th: {
          fontSize: "xs",
          fontWeight: "500",
          letterSpacing: "0.02em",
          textTransform: "none",
          color: "#71717a",
          background: "#fafafa",
          borderColor: "#e4e4e7 !important",
          borderBottomColor: "#e4e4e7 !important",
          borderTop: "1px solid",
          borderTopColor: "#e4e4e7 !important",
          _first: {
            borderLeft: "1px solid",
            borderColor: "#e4e4e7 !important",
          },
          _last: {
            borderRight: "1px solid",
            borderColor: "#e4e4e7 !important",
          },
          _dark: {
            color: "#a1a1aa",
            borderColor: "#27272a !important",
            background: "#111113",
          },
        },
        td: {
          transition: "background-color .15s ease-out",
          borderColor: "#e4e4e7",
          borderBottomColor: "#e4e4e7 !important",
          _first: {
            borderLeft: "1px solid",
            borderColor: "#e4e4e7",
            _dark: {
              borderColor: "#27272a",
            },
          },
          _last: {
            borderRight: "1px solid",
            borderColor: "#e4e4e7",
            _dark: {
              borderColor: "#27272a",
            },
          },
          _dark: {
            borderColor: "#27272a",
            borderBottomColor: "#27272a !important",
          },
        },
        tr: {
          "&.interactive": {
            cursor: "pointer",
            _hover: {
              "& > td": {
                bg: "#f4f4f5",
              },
              _dark: {
                "& > td": {
                  bg: "#18181b",
                },
              },
            },
          },
          _last: {
            "& > td": {
              _first: {
                borderBottomLeftRadius: "8px",
              },
              _last: {
                borderBottomRightRadius: "8px",
              },
            },
          },
        },
      },
    },
  },
});
