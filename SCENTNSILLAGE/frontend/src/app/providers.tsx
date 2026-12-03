import type { PropsWithChildren } from "react";
import { Provider } from "react-redux";
import { QueryClientProvider } from "@tanstack/react-query";
import { store } from "@/app/store";
import { queryClient } from "@/app/queryClient";
import { AuthBootstrap } from "@/features/auth/components/AuthBootstrap";
import { ThemeProvider } from "@/features/theme/context/ThemeContext";

export function AppProviders({ children }: PropsWithChildren) {
  return (
    <Provider store={store}>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider>
          <AuthBootstrap>{children}</AuthBootstrap>
        </ThemeProvider>
      </QueryClientProvider>
    </Provider>
  );
}
