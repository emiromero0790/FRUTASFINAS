import React, { createContext, useContext, useState, ReactNode } from 'react';
import { User } from '../types';
import { supabase, signInWithEmail, signOut, getCurrentUser, PAGE_SYSTEM } from '../lib/supabase';
import { markLoggedIn, markLoggedOut, wasLoggedIn } from '../utils/appSystem';
import { useAutoSync } from '../hooks/useAutoSync';
import { Database } from '../types/database';
import { saveOfflineSession, getOfflineSession, clearOfflineSession } from '../db/indexeddb';
import { syncClientsToOffline } from '../utils/sync';

interface AuthContextType {
  user: User | null;
  userPermissions: UserPermissions | null;
  login: (email: string, password: string) => Promise<boolean>;
  loginPOS: (email: string, password: string) => Promise<boolean>;
  logout: () => void;
  isAuthenticated: boolean;
  loading: boolean;
  hasPermission: (permission: keyof UserPermissions) => boolean;
}

interface UserPermissions {
  permiso_corte_normal: boolean;
  permiso_des_reimpresion_remisiones: boolean;
  permiso_cancelaciones: boolean;
  permiso_cobro_directo: boolean;
  permiso_precio_libre: boolean;
  permiso_venta_sin_existencia: boolean;
  permiso_ventas_credito: boolean;
  permiso_ventas_especiales: boolean;
  permiso_antipos: boolean;
  permiso_ver_imprimir_cortes: boolean;
  permiso_agregar_clientes: boolean;
  editar_ventas_pagadas: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [userPermissions, setUserPermissions] = useState<UserPermissions | null>(null);
  const [loading, setLoading] = useState(true);
  // Mientras se recupera una sesión abierta al recargar la página.
  const [restoring, setRestoring] = useState(true);

  // Auto-sync for user-related data
  useAutoSync({
    onDataUpdate: () => {
      // Refresh user data if needed
      console.log('User data sync triggered');
    },
    interval: 10000, // 10 seconds
    tables: ['users']
  });

  const login = async (email: string, password: string): Promise<boolean> => {
    try {
      setLoading(true);
      const { user: authUser } = await signInWithEmail(email, password);
      
      if (authUser) {
        // Get user profile from our users table
        const { data: userProfile, error } = await supabase
          .from('users')
          .select(`
            id, name, email, role, avatar,
            permiso_corte_normal,
            permiso_des_reimpresion_remisiones,
            permiso_cancelaciones,
            permiso_cobro_directo,
            permiso_precio_libre,
            permiso_venta_sin_existencia,
            permiso_ventas_credito,
            permiso_ventas_especiales,
            permiso_antipos,
            permiso_ver_imprimir_cortes,
            permiso_agregar_clientes,
            editar_ventas_pagadas
          `)
          .eq('auth_id', authUser.id)
          .single();

        if (error) {
          console.error('Error fetching user profile:', error);
          setLoading(false);
          return false;
        }

        if (userProfile) {
          // Only Admin or Administrador can access ERS/ERP
          if (userProfile.role !== 'Admin' && userProfile.role !== 'Administrador') {
            console.log('ERS access denied for role:', userProfile.role);
            // No dejar guardada en el ERP la sesión de alguien sin acceso.
            await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
            setLoading(false);
            return false;
          }

          const userData: User = {
            id: userProfile.id,
            name: userProfile.name,
            email: userProfile.email,
            role: userProfile.role,
            avatar: userProfile.avatar
          };
          
          const permissions: UserPermissions = {
            permiso_corte_normal: userProfile.permiso_corte_normal || false,
            permiso_des_reimpresion_remisiones: userProfile.permiso_des_reimpresion_remisiones || false,
            permiso_cancelaciones: userProfile.permiso_cancelaciones || false,
            permiso_cobro_directo: userProfile.permiso_cobro_directo || false,
            permiso_precio_libre: userProfile.permiso_precio_libre || false,
            permiso_venta_sin_existencia: userProfile.permiso_venta_sin_existencia || false,
            permiso_ventas_credito: userProfile.permiso_ventas_credito || false,
            permiso_ventas_especiales: userProfile.permiso_ventas_especiales || false,
            permiso_antipos: userProfile.permiso_antipos || false,
            permiso_ver_imprimir_cortes: userProfile.permiso_ver_imprimir_cortes || false,
            permiso_agregar_clientes: userProfile.permiso_agregar_clientes || false,
            editar_ventas_pagadas: userProfile.editar_ventas_pagadas || false
          };
          
          markLoggedIn('ERP');
          setUser(userData);
          setUserPermissions(permissions);
          setLoading(false);
          return true;
        }
      }
      setLoading(false);
      return false;
    } catch (error) {
      console.error('Login error:', error);
      setLoading(false);
      return false;
    }
  };

  const loginPOS = async (email: string, password: string): Promise<boolean> => {
    try {
      const { user: authUser } = await signInWithEmail(email, password);
      
      if (authUser) {
        // Get user profile from our users table
        const { data: userProfile, error } = await supabase
          .from('users')
          .select(`
            id, name, email, role, avatar,
            permiso_corte_normal,
            permiso_des_reimpresion_remisiones,
            permiso_cancelaciones,
            permiso_cobro_directo,
            permiso_precio_libre,
            permiso_venta_sin_existencia,
            permiso_ventas_credito,
            permiso_ventas_especiales,
            permiso_antipos,
            permiso_ver_imprimir_cortes,
            permiso_agregar_clientes,
            editar_ventas_pagadas
          `)
          .eq('auth_id', authUser.id)
          .single();

        if (error) {
          console.error('Error fetching user profile for POS:', error);
          return false;
        }

        if (userProfile) {
          const userData: User = {
            id: userProfile.id,
            name: userProfile.name,
            email: userProfile.email,
            role: userProfile.role,
            avatar: userProfile.avatar,
            // Include permissions directly in user object for POS access
            permiso_corte_normal: userProfile.permiso_corte_normal || false,
            permiso_des_reimpresion_remisiones: userProfile.permiso_des_reimpresion_remisiones || false,
            permiso_cancelaciones: userProfile.permiso_cancelaciones || false,
            permiso_cobro_directo: userProfile.permiso_cobro_directo || false,
            permiso_precio_libre: userProfile.permiso_precio_libre || false,
            permiso_venta_sin_existencia: userProfile.permiso_venta_sin_existencia || false,
            permiso_ventas_credito: userProfile.permiso_ventas_credito || false,
            permiso_ventas_especiales: userProfile.permiso_ventas_especiales || false,
            permiso_antipos: userProfile.permiso_antipos || false,
            permiso_ver_imprimir_cortes: userProfile.permiso_ver_imprimir_cortes || false,
            permiso_agregar_clientes: userProfile.permiso_agregar_clientes || false,
            editar_ventas_pagadas: userProfile.editar_ventas_pagadas || false
          };
          
          const permissions: UserPermissions = {
            permiso_corte_normal: userProfile.permiso_corte_normal || false,
            permiso_des_reimpresion_remisiones: userProfile.permiso_des_reimpresion_remisiones || false,
            permiso_cancelaciones: userProfile.permiso_cancelaciones || false,
            permiso_cobro_directo: userProfile.permiso_cobro_directo || false,
            permiso_precio_libre: userProfile.permiso_precio_libre || false,
            permiso_venta_sin_existencia: userProfile.permiso_venta_sin_existencia || false,
            permiso_ventas_credito: userProfile.permiso_ventas_credito || false,
            permiso_ventas_especiales: userProfile.permiso_ventas_especiales || false,
            permiso_antipos: userProfile.permiso_antipos || false,
            permiso_ver_imprimir_cortes: userProfile.permiso_ver_imprimir_cortes || false,
            permiso_agregar_clientes: userProfile.permiso_agregar_clientes || false,
            editar_ventas_pagadas: userProfile.editar_ventas_pagadas || false
          };
          
          markLoggedIn('POS');
          setUser(userData);
          setUserPermissions(permissions);
          
          // Save session to IndexedDB for offline access
          try {
            const session = await supabase.auth.getSession();
            if (session.data.session) {
              await saveOfflineSession({
                id: 'current_session',
                user_id: userData.id,
                user_email: userData.email,
                user_name: userData.name,
                user_role: userData.role,
                access_token: session.data.session.access_token,
                refresh_token: session.data.session.refresh_token || '',
                expires_at: session.data.session.expires_at ? session.data.session.expires_at * 1000 : Date.now() + 86400000,
                created_at: new Date().toISOString()
              });
              console.log('💾 Sesión guardada para acceso offline');
              
              // Sync clients to IndexedDB for offline credit sales
              syncClientsToOffline().then(count => {
                console.log(`👥 ${count} clientes sincronizados para ventas a crédito offline`);
              }).catch(err => {
                console.error('Error sincronizando clientes:', err);
              });
            }
          } catch (sessionError) {
            console.error('Error guardando sesión offline:', sessionError);
          }
          
          return true;
        }
      }
      return false;
    } catch (error) {
      console.error('POS Login error:', error);
      
      // Try offline login if network error - but ONLY if email matches stored session
      if (!navigator.onLine || (error instanceof Error && error.message.includes('network'))) {
        console.log('📴 Intentando login offline...');
        const offlineSession = await getOfflineSession();
        
        if (offlineSession) {
          // SECURITY: Verify that the email matches the stored session
          if (offlineSession.user_email.toLowerCase() !== email.toLowerCase()) {
            console.log('❌ Email no coincide con sesión guardada');
            throw new Error('Sin conexión. El email no coincide con la sesión guardada. Intenta con el usuario que inició sesión previamente.');
          }
          
          // Note: We cannot verify password offline as we don't store it
          // The security relies on: 1) matching email, 2) session expiration (24h), 3) physical device access
          console.log('⚠️ Acceso offline permitido para:', offlineSession.user_email);
          
          const userData: User = {
            id: offlineSession.user_id,
            name: offlineSession.user_name,
            email: offlineSession.user_email,
            role: offlineSession.user_role as 'Admin' | 'Warehouse' | 'Sales' | 'POS',
            avatar: undefined
          };
          
          setUser(userData);
          console.log('✅ Login offline exitoso:', userData.name);
          return true;
        } else {
          throw new Error('Sin conexión y no hay sesión guardada. Necesitas conexión a internet para iniciar sesión por primera vez.');
        }
      }
      
      throw error;
    }
  };

const logout = async () => {
  try {
    await signOut();
    setUser(null);
    setUserPermissions(null);

    // Clear offline session
    await clearOfflineSession();
    console.log('🗑️ Sesión offline eliminada');

    // Solo se cierra el sistema de esta página; el otro sigue abierto.
    markLoggedOut(PAGE_SYSTEM);

    // Redirige al login limpiamente
    window.location.href = '/login';
  } catch (error) {
    console.error('Logout error:', error);
    // Clear offline session even on error
    try {
      await clearOfflineSession();
    } catch (e) {
      console.error('Error clearing offline session:', e);
    }
    // Forzar redirección incluso si hay error
    markLoggedOut(PAGE_SYSTEM);
    window.location.href = '/login';
  }
};


  const hasPermission = (permission: keyof UserPermissions): boolean => {
    // Admin users have all permissions
    if (user?.role === 'Admin') {
      return true;
    }
    
    // Check specific permission
    return userPermissions?.[permission] || false;
  };

  // Check for existing session and listen for auth changes
  React.useEffect(() => {
    // Al recargar la página (F5) se recupera la sesión que sigue abierta, para no
    // perder el turno ni los pedidos en pestañas. "Cerrar sesión" la termina.
    const getSession = async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (session?.user && wasLoggedIn(PAGE_SYSTEM)) {
          const { data: userProfile } = await supabase
            .from('users')
            .select('*')
            .eq('auth_id', session.user.id)
            .single();

          const isERP = PAGE_SYSTEM === 'ERP';
          const allowed = userProfile && (!isERP || userProfile.role === 'Admin' || userProfile.role === 'Administrador');
          if (allowed) {
            const permissions: UserPermissions = {
              permiso_corte_normal: userProfile.permiso_corte_normal || false,
              permiso_des_reimpresion_remisiones: userProfile.permiso_des_reimpresion_remisiones || false,
              permiso_cancelaciones: userProfile.permiso_cancelaciones || false,
              permiso_cobro_directo: userProfile.permiso_cobro_directo || false,
              permiso_precio_libre: userProfile.permiso_precio_libre || false,
              permiso_venta_sin_existencia: userProfile.permiso_venta_sin_existencia || false,
              permiso_ventas_credito: userProfile.permiso_ventas_credito || false,
              permiso_ventas_especiales: userProfile.permiso_ventas_especiales || false,
              permiso_antipos: userProfile.permiso_antipos || false,
              permiso_ver_imprimir_cortes: userProfile.permiso_ver_imprimir_cortes || false,
              permiso_agregar_clientes: userProfile.permiso_agregar_clientes || false,
              editar_ventas_pagadas: userProfile.editar_ventas_pagadas || false
            };
            const userData: User = {
              id: userProfile.id,
              name: userProfile.name,
              email: userProfile.email,
              role: userProfile.role,
              avatar: userProfile.avatar,
              ...permissions
            };
            setUser(userData);
            setUserPermissions(permissions);
          }
        }
      } catch (error) {
        console.error('Session error:', error);
      } finally {
        setLoading(false);
        setRestoring(false);
      }
    };

    getSession();

    // Listen for auth changes
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      async (event, session) => {
        if (event === 'SIGNED_OUT') {
          setUser(null);
          setUserPermissions(null);
          window.location.href = '/login';
        } else if (false && event === 'SIGNED_IN' && session?.user) {
          const { data: userProfile } = await supabase
            .from('users')
            .select('*')
            .eq('auth_id', session.user.id)
            .single();

          if (userProfile) {
            const userData: User = {
              id: userProfile.id,
              name: userProfile.name,
              email: userProfile.email,
              role: userProfile.role,
              avatar: userProfile.avatar
            };
            setUser(userData);
          }
        }
        setLoading(false);
      }
    );

    return () => {
      subscription.unsubscribe();
    };
  }, []);


  return (
    <AuthContext.Provider value={{
      user,
      userPermissions,
      login,
      loginPOS,
      logout,
      isAuthenticated: !!user,
      loading: restoring,
      hasPermission
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}