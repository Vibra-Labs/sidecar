/**
 * AccountSwitcher
 * Bottom sheet for switching between connected accounts. Controlled via `visible`.
 */

import React, { useState, useCallback, useMemo, useRef, useEffect } from 'react';
import { View, Pressable, TextInput, FlatList } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';

import { BottomSheet, BottomSheetRef } from './ui/BottomSheet';
import { Avatar } from './ui/Avatar';
import { Text } from './ui/Text';
import { Badge } from './ui/Badge';
import { PlatformIcon, PLATFORM_LABELS, toPlatformKey } from './ui/PlatformIcon';
import { ThreadsAccount } from '../services/api';
import { useThemeColors } from '../hooks/useThemeColors';
import { formatCount } from '../lib/utils';

/** Show the search field only when there are enough accounts to need it. */
const SEARCH_THRESHOLD = 5;

interface AccountSwitcherProps {
  visible: boolean;
  onClose: () => void;
  accounts: ThreadsAccount[];
  selectedAccountId?: string;
  onSelectAccount: (account: ThreadsAccount) => void;
}

export function AccountSwitcher({
  visible,
  onClose,
  accounts,
  selectedAccountId,
  onSelectAccount,
}: AccountSwitcherProps) {
  const bottomSheetRef = useRef<BottomSheetRef>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const { mutedForeground, placeholder } = useThemeColors();
  const showSearch = accounts.length >= SEARCH_THRESHOLD;

  useEffect(() => {
    if (visible) {
      bottomSheetRef.current?.open(showSearch ? 0.9 : 0.5);
    } else {
      bottomSheetRef.current?.close();
    }
  }, [visible, showSearch]);

  const filteredAccounts = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return accounts;
    return accounts.filter(
      (account) =>
        account.username?.toLowerCase().includes(query) ||
        account.platform?.toLowerCase().includes(query)
    );
  }, [accounts, searchQuery]);

  const handleSelectAccount = useCallback(
    (account: ThreadsAccount) => {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      onSelectAccount(account);
      setSearchQuery('');
      bottomSheetRef.current?.close();
      onClose();
    },
    [onSelectAccount, onClose]
  );

  return (
    <BottomSheet
      ref={bottomSheetRef}
      onClose={onClose}
      snapPoints={[0.5, 0.9]}
      defaultSnapPoint={showSearch ? 0.9 : 0.5}
    >
      <View className="flex-1">
        <Text variant="headline" className="px-4 pb-3">
          Switch account
        </Text>

        {showSearch && (
          <View className="mx-4 mb-4 flex-row items-center gap-2 rounded-control bg-muted px-3 py-2.5">
            <Ionicons name="search-outline" size={20} color={mutedForeground} />
            <TextInput
              className="flex-1 text-[17px] text-foreground"
              placeholder="Search accounts..."
              placeholderTextColor={placeholder}
              value={searchQuery}
              onChangeText={setSearchQuery}
              autoCapitalize="none"
              autoCorrect={false}
              accessibilityLabel="Search accounts"
            />
            {searchQuery.length > 0 && (
              <Pressable
                onPress={() => setSearchQuery('')}
                accessibilityRole="button"
                accessibilityLabel="Clear search"
              >
                <Ionicons name="close-circle" size={20} color={mutedForeground} />
              </Pressable>
            )}
          </View>
        )}

        <FlatList
          data={filteredAccounts}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => (
            <AccountItem
              account={item}
              isSelected={item.id === selectedAccountId}
              onPress={handleSelectAccount}
            />
          )}
          contentContainerClassName="px-4 pb-4 gap-2"
          showsVerticalScrollIndicator={false}
          ListEmptyComponent={
            <View className="items-center py-12">
              <Text variant="headline">No accounts found</Text>
              <Text variant="callout" className="mt-2 text-muted-foreground">
                Try a different search term
              </Text>
            </View>
          }
        />
      </View>
    </BottomSheet>
  );
}

interface AccountItemProps {
  account: ThreadsAccount;
  isSelected: boolean;
  onPress: (account: ThreadsAccount) => void;
}

function AccountItem({ account, isSelected, onPress }: AccountItemProps) {
  const { primary } = useThemeColors();
  const platformLabel = PLATFORM_LABELS[toPlatformKey(account.platform)];
  const needsAttention = account.needsReauth || account.status !== 'active';

  return (
    <Pressable
      onPress={() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        onPress(account);
      }}
      accessibilityRole="button"
      accessibilityLabel={`${platformLabel} account @${account.username}`}
      accessibilityState={{ selected: isSelected }}
      className={`min-h-[64px] flex-row items-center gap-3 rounded-control border p-3 ${
        isSelected ? 'border-primary bg-primary/10' : 'border-border bg-card'
      }`}
    >
      <View>
        <Avatar
          source={account.profilePictureUrl ? { uri: account.profilePictureUrl } : undefined}
          fallback={account.username?.charAt(0).toUpperCase() || 'A'}
          size="default"
        />
        <View className="absolute -bottom-1 -right-1">
          <PlatformIcon platform={account.platform} size={18} ring />
        </View>
      </View>

      <View className="flex-1">
        <Text variant="body" className="font-medium" numberOfLines={1}>
          @{account.username}
        </Text>
        <Text variant="caption1" numberOfLines={1}>
          {platformLabel}
          {account.followersCount ? ` · ${formatCount(account.followersCount)} followers` : ''}
        </Text>
      </View>

      {needsAttention && (
        <Badge variant="destructive">{account.needsReauth ? 'Reconnect' : account.status}</Badge>
      )}
      {isSelected && <Ionicons name="checkmark-circle" size={24} color={primary} />}
    </Pressable>
  );
}
