import React, { useState, useEffect } from 'react';
import {
  Modal,
  Button,
  Group,
  TextInput,
  Textarea,
  Select,
  TagsInput,
  Stack,
  Text,
  Title,
  Radio,
  Card,
  Box,
  Badge,
  Progress,
} from '@mantine/core';
import { notifications } from '@mantine/notifications';
import {
  IconChecks,
} from '@tabler/icons-react';
import { useAuth } from '../contexts/AuthContext';
import { useImpersonation } from '../contexts/ImpersonationContext';
import { useBrandSets } from '../contexts/BrandSetContext';
import apiService from '../services/api';
import { useTranslation } from 'react-i18next';

/** Brand profile fields edited by the wizard (Select-driven fields can be cleared to null). */
export interface BrandSetupFormData {
  brandName: string;
  description: string;
  website: string;
  industry: string | null;
  customIndustry: string;
  tone: string;
  customTone: string;
  writingStyle: string;
  humorLevel: string;
  customHumor: string;
  targetAudience: string;
  businessLocation: string | null;
  customLocation: string;
  contentPillars: string[];
  topicsToFocus: string[];
  topicsToAvoid: string[];
  callToActionStyle: string | null;
  hashtagStrategy: string | null;
  postFrequency: string | null;
}

export interface BrandSetupWizardProps {
  opened: boolean;
  onClose: () => void;
  onComplete: () => void;
  existingBrand?: Partial<BrandSetupFormData> | null;
  brandSetId?: string | null;
}

interface WizardOption {
  value: string;
  label: string;
  description?: string;
}

const BrandSetupWizard = ({
  opened,
  onClose,
  onComplete,
  existingBrand = null,
  brandSetId: propBrandSetId = null,
}: BrandSetupWizardProps): JSX.Element => {
  const { user } = useAuth();
  const { getTargetUserId } = useImpersonation();
  const { selectedSetId } = useBrandSets();
  const { t } = useTranslation();
  const [active, setActive] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(false);

  // Form data - initialized with existing brand data if available
  const [formData, setFormData] = useState<BrandSetupFormData>({
    brandName: existingBrand?.brandName || '',
    description: existingBrand?.description || '',
    website: existingBrand?.website || '',
    industry: existingBrand?.industry || '',
    customIndustry: existingBrand?.customIndustry || '',
    tone: existingBrand?.tone || 'professional',
    customTone: existingBrand?.customTone || '',
    writingStyle: existingBrand?.writingStyle || 'conversational',
    humorLevel: existingBrand?.humorLevel || 'none',
    customHumor: existingBrand?.customHumor || '',
    targetAudience: existingBrand?.targetAudience || '',
    businessLocation: existingBrand?.businessLocation || 'global',
    customLocation: existingBrand?.customLocation || '',
    contentPillars: existingBrand?.contentPillars || [],
    topicsToFocus: existingBrand?.topicsToFocus || [],
    topicsToAvoid: existingBrand?.topicsToAvoid || [],
    callToActionStyle: existingBrand?.callToActionStyle || 'subtle',
    hashtagStrategy: existingBrand?.hashtagStrategy || 'moderate',
    postFrequency: existingBrand?.postFrequency || 'few-times-week',
  });

  // Update form data when existingBrand changes
  useEffect(() => {
    if (existingBrand) {
      setFormData({
        brandName: existingBrand.brandName || '',
        description: existingBrand.description || '',
        website: existingBrand.website || '',
        industry: existingBrand.industry || '',
        customIndustry: existingBrand.customIndustry || '',
        tone: existingBrand.tone || 'professional',
        customTone: existingBrand.customTone || '',
        writingStyle: existingBrand.writingStyle || 'conversational',
        humorLevel: existingBrand.humorLevel || 'none',
        customHumor: existingBrand.customHumor || '',
        targetAudience: existingBrand.targetAudience || '',
        businessLocation: existingBrand.businessLocation || 'global',
        customLocation: existingBrand.customLocation || '',
        contentPillars: existingBrand.contentPillars || [],
        topicsToFocus: existingBrand.topicsToFocus || [],
        topicsToAvoid: existingBrand.topicsToAvoid || [],
        callToActionStyle: existingBrand.callToActionStyle || 'subtle',
        hashtagStrategy: existingBrand.hashtagStrategy || 'moderate',
        postFrequency: existingBrand.postFrequency || 'few-times-week',
      });
    }
  }, [existingBrand]);

  const updateField = <K extends keyof BrandSetupFormData>(field: K, value: BrandSetupFormData[K]): void => {
    setFormData(prev => ({ ...prev, [field]: value }));
  };

  const nextStep = (): void => {
    if (active < 4) {
      setActive(active + 1);
    }
  };

  const prevStep = (): void => {
    if (active > 0) {
      setActive(active - 1);
    }
  };

  const isStepValid = (step: number): boolean => {
    switch (step) {
      case 0: // Basic Info
        return Boolean(formData.brandName.trim() && formData.targetAudience.trim());
      case 1: // Tone & Style
        return Boolean(formData.tone && formData.writingStyle);
      case 2: // Content Strategy
        return formData.contentPillars.length > 0;
      case 3: // Preferences
        return true; // All optional
      default:
        return true;
    }
  };

  const handleComplete = async (): Promise<void> => {
    const effectiveUserId = getTargetUserId() || user?.uid;
    if (!effectiveUserId) return;

    setLoading(true);
    try {
      // Use brandSetId from prop or context
      const brandSetIdToUse = propBrandSetId || selectedSetId || null;

      const brandProfile = {
        userId: effectiveUserId,
        ...formData,
        setupCompleted: true,
        brandSetId: brandSetIdToUse, // Associate with brand set
      };

      console.log('Saving brand profile for user:', effectiveUserId, 'brandSet:', brandSetIdToUse);
      await apiService.saveBrandProfile(brandProfile, brandSetIdToUse);

      notifications.show({
        title: existingBrand ? t('brandSetup.updated') : t('brandSetup.complete'),
        message: t('brandSetup.successMsg'),
        color: 'green',
      });

      onComplete();
      onClose();
    } catch (error) {
      console.error('Failed to save brand profile:', error);
      notifications.show({
        title: t('brandSetup.failed'),
        message: t('brandSetup.failedMsg'),
        color: 'red',
      });
    } finally {
      setLoading(false);
    }
  };

  const industryOptions: WizardOption[] = [
    { value: 'technology', label: 'Technology' },
    { value: 'healthcare', label: 'Healthcare' },
    { value: 'finance', label: 'Finance' },
    { value: 'education', label: 'Education' },
    { value: 'retail', label: 'Retail' },
    { value: 'food-beverage', label: 'Food & Beverage' },
    { value: 'fitness', label: 'Fitness & Wellness' },
    { value: 'entertainment', label: 'Entertainment' },
    { value: 'real-estate', label: 'Real Estate' },
    { value: 'consulting', label: 'Consulting' },
    { value: 'creative', label: 'Creative & Design' },
    { value: 'other', label: 'Other' },
  ];

  const toneOptions: WizardOption[] = [
    { value: 'professional', label: 'Professional', description: 'Formal, business-focused' },
    { value: 'casual', label: 'Casual', description: 'Relaxed, informal' },
    { value: 'friendly', label: 'Friendly', description: 'Warm, approachable' },
    { value: 'authoritative', label: 'Authoritative', description: 'Expert, confident' },
    { value: 'playful', label: 'Playful', description: 'Fun, creative' },
    { value: 'custom', label: 'Custom', description: 'Define your own tone' },
  ];

  const styleOptions: WizardOption[] = [
    { value: 'conversational', label: 'Conversational', description: 'Like talking to a friend' },
    { value: 'educational', label: 'Educational', description: 'Teaching and informing' },
    { value: 'entertaining', label: 'Entertaining', description: 'Fun and engaging' },
    { value: 'inspirational', label: 'Inspirational', description: 'Motivating and uplifting' },
    { value: 'formal', label: 'Formal', description: 'Professional documentation' },
  ];

  const humorOptions: WizardOption[] = [
    { value: 'none', label: 'No Humor', description: 'Stick to facts, keep it serious' },
    { value: 'mild', label: 'Mild Humor', description: 'Light, safe jokes and wordplay' },
    { value: 'moderate', label: 'Moderate Humor', description: 'Clever wit and personality' },
    { value: 'edgy', label: 'Edgy Humor', description: 'Bold, sarcastic, push boundaries' },
    { value: 'custom', label: 'Custom', description: 'Define your own humor style' },
  ];

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={
        <Text fw={600}>{existingBrand ? t('brandSetup.editTitle') : t('brandSetup.setupTitle')}</Text>
      }
      size="lg"
      centered
      radius="md"
      closeOnClickOutside={false}
    >
      <Stack gap="lg">
        <Text size="sm" c="dimmed">
          {t('brandSetup.subtitle')}
        </Text>

        <Stack gap={6}>
          <Text size="xs" c="dimmed">Step {active + 1} of 5</Text>
          <Progress value={((active + 1) / 5) * 100} size="sm" />
        </Stack>

        <Box>
          {/* Step 1: Basic Info */}
          {active === 0 && (
            <Stack gap="lg">
              <Box ta="center" mb="md">
                <Title order={4} mb={4}>{t('brandSetup.step1Title')}</Title>
                <Text size="sm" c="dimmed">{t('brandSetup.step1Desc')}</Text>
              </Box>

              <Stack gap="md">
                <TextInput
                  label={t('brandSetup.brandName')}
                  placeholder={t('brandSetup.brandNamePlaceholder')}
                  value={formData.brandName}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => updateField('brandName', e.target.value)}
                  required
                />

                <Textarea
                  label={t('brandSetup.description')}
                  placeholder={t('brandSetup.descriptionPlaceholder')}
                  value={formData.description}
                  onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => updateField('description', e.target.value)}
                  minRows={2}
                  maxRows={4}
                />

                <Group grow>
                  <TextInput
                    label={t('brandSetup.website')}
                    placeholder="https://yoursite.com (optional)"
                    value={formData.website}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => updateField('website', e.target.value)}
                  />

                  <Select
                    label={t('brandSetup.industry')}
                    placeholder={t('brandSetup.selectIndustry')}
                    value={formData.industry}
                    onChange={(value: string | null) => updateField('industry', value)}
                    data={industryOptions}
                  />
                </Group>

                {formData.industry === 'other' && (
                  <TextInput
                    label={t('brandSetup.customIndustry')}
                    placeholder={t('brandSetup.customIndustryPlaceholder')}
                    value={formData.customIndustry}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => updateField('customIndustry', e.target.value)}
                    required
                  />
                )}

                <TextInput
                  label={t('brandSetup.targetAudience')}
                  placeholder={t('brandSetup.targetAudiencePlaceholder')}
                  value={formData.targetAudience}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => updateField('targetAudience', e.target.value)}
                  required
                />

                <Select
                  label={t('brandSetup.location')}
                  placeholder={t('brandSetup.selectLocation')}
                  description={t('brandSetup.locationDesc')}
                  value={formData.businessLocation}
                  onChange={(value: string | null) => updateField('businessLocation', value)}
                  data={[
                    { value: 'global', label: 'Global/Online Business' },
                    { value: 'us-northeast', label: 'US - Northeast (NY, MA, PA, etc.)' },
                    { value: 'us-southeast', label: 'US - Southeast (FL, GA, NC, etc.)' },
                    { value: 'us-midwest', label: 'US - Midwest (IL, OH, MI, etc.)' },
                    { value: 'us-southwest', label: 'US - Southwest (TX, AZ, NM, etc.)' },
                    { value: 'us-west', label: 'US - West Coast (CA, WA, OR, etc.)' },
                    { value: 'canada', label: 'Canada' },
                    { value: 'uk', label: 'United Kingdom' },
                    { value: 'europe', label: 'Europe' },
                    { value: 'australia', label: 'Australia/New Zealand' },
                    { value: 'custom', label: 'Other/Specific Location' },
                  ]}
                />

                {formData.businessLocation === 'custom' && (
                  <TextInput
                    label={t('brandSetup.specificLocation')}
                    placeholder={t('brandSetup.specificLocationPlaceholder')}
                    description={t('brandSetup.specificLocationDesc')}
                    value={formData.customLocation}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => updateField('customLocation', e.target.value)}
                  />
                )}
              </Stack>
            </Stack>
          )}

          {/* Step 2: Tone & Style */}
          {active === 1 && (
            <Stack gap="lg">
              <Box ta="center" mb="md">
                <Title order={4} mb={4}>{t('brandSetup.step2Title')}</Title>
                <Text size="sm" c="dimmed">{t('brandSetup.step2Desc')}</Text>
              </Box>

              <Stack gap="md">
                <Box>
                  <Text size="sm" fw={500} mb="xs">{t('brandSetup.brandTone')}</Text>
                  <Stack gap="xs">
                    {toneOptions.map((option) => (
                      <Card
                        key={option.value}
                        p="sm"
                        withBorder
                        style={{
                          cursor: 'pointer',
                          backgroundColor: formData.tone === option.value ? 'var(--accent-soft)' : 'transparent',
                          borderColor: formData.tone === option.value ? 'var(--accent)' : undefined
                        }}
                        onClick={() => updateField('tone', option.value)}
                      >
                        <Group justify="space-between" align="center">
                          <Box>
                            <Text size="sm" fw={500}>{option.label}</Text>
                            <Text size="xs" c="dimmed">{option.description}</Text>
                          </Box>
                          <Radio
                            checked={formData.tone === option.value}
                            onChange={() => updateField('tone', option.value)}
                          />
                        </Group>
                      </Card>
                    ))}
                  </Stack>
                </Box>

                {formData.tone === 'custom' && (
                  <TextInput
                    label={t('brandSetup.customTone')}
                    placeholder={t('brandSetup.customTonePlaceholder')}
                    value={formData.customTone}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => updateField('customTone', e.target.value)}
                  />
                )}

                <Box>
                  <Text size="sm" fw={500} mb="xs">{t('brandSetup.writingStyle')}</Text>
                  <Stack gap="xs">
                    {styleOptions.map((option) => (
                      <Card
                        key={option.value}
                        p="sm"
                        withBorder
                        style={{
                          cursor: 'pointer',
                          backgroundColor: formData.writingStyle === option.value ? 'var(--accent-soft)' : 'transparent',
                          borderColor: formData.writingStyle === option.value ? 'var(--accent)' : undefined
                        }}
                        onClick={() => updateField('writingStyle', option.value)}
                      >
                        <Group justify="space-between" align="center">
                          <Box>
                            <Text size="sm" fw={500}>{option.label}</Text>
                            <Text size="xs" c="dimmed">{option.description}</Text>
                          </Box>
                          <Radio
                            checked={formData.writingStyle === option.value}
                            onChange={() => updateField('writingStyle', option.value)}
                          />
                        </Group>
                      </Card>
                    ))}
                  </Stack>
                </Box>

                <Box>
                  <Text size="sm" fw={500} mb="xs">{t('brandSetup.humorLevel')}</Text>
                  <Text size="xs" c="dimmed" mb="sm">{t('brandSetup.humorLevelDesc')}</Text>
                  <Stack gap="xs">
                    {humorOptions.map((option) => (
                      <Card
                        key={option.value}
                        p="sm"
                        withBorder
                        style={{
                          cursor: 'pointer',
                          backgroundColor: formData.humorLevel === option.value ? 'var(--accent-soft)' : 'transparent',
                          borderColor: formData.humorLevel === option.value ? 'var(--accent)' : undefined
                        }}
                        onClick={() => updateField('humorLevel', option.value)}
                      >
                        <Group justify="space-between" align="center">
                          <Box>
                            <Text size="sm" fw={500}>{option.label}</Text>
                            <Text size="xs" c="dimmed">{option.description}</Text>
                          </Box>
                          <Radio
                            checked={formData.humorLevel === option.value}
                            onChange={() => updateField('humorLevel', option.value)}
                          />
                        </Group>
                      </Card>
                    ))}
                  </Stack>
                </Box>

                {formData.humorLevel === 'custom' && (
                  <TextInput
                    label={t('brandSetup.customHumor')}
                    placeholder={t('brandSetup.customHumorPlaceholder')}
                    value={formData.customHumor}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => updateField('customHumor', e.target.value)}
                  />
                )}
              </Stack>
            </Stack>
          )}

          {/* Step 3: Content Strategy */}
          {active === 2 && (
            <Stack gap="lg">
              <Box ta="center" mb="md">
                <Title order={4} mb={4}>{t('brandSetup.step3Title')}</Title>
                <Text size="sm" c="dimmed">{t('brandSetup.step3Desc')}</Text>
              </Box>

              <Stack gap="md">
                <TagsInput
                  label={t('brandSetup.contentTopics')}
                  description={t('brandSetup.contentTopicsDesc')}
                  placeholder={t('brandSetup.topicsPlaceholder')}
                  value={formData.contentPillars}
                  onChange={(value: string[]) => updateField('contentPillars', value)}
                  required
                />

                <TagsInput
                  label={t('brandSetup.topicsAvoid')}
                  description={t('brandSetup.topicsAvoidDesc')}
                  placeholder={t('brandSetup.topicsAvoidPlaceholder')}
                  value={formData.topicsToAvoid}
                  onChange={(value: string[]) => updateField('topicsToAvoid', value)}
                />
              </Stack>
            </Stack>
          )}

          {/* Step 4: Posting Preferences */}
          {active === 3 && (
            <Stack gap="lg">
              <Box ta="center" mb="md">
                <Title order={4} mb={4}>{t('brandSetup.step4Title')}</Title>
                <Text size="sm" c="dimmed">{t('brandSetup.step4Desc')}</Text>
              </Box>

              <Stack gap="md">
                <Select
                  label={t('brandSetup.ctaStyle')}
                  description={t('brandSetup.ctaStyleDesc')}
                  value={formData.callToActionStyle}
                  onChange={(value: string | null) => updateField('callToActionStyle', value)}
                  data={[
                    { value: 'direct', label: 'Direct - Clear action requests' },
                    { value: 'subtle', label: 'Subtle - Gentle encouragement' },
                    { value: 'question-based', label: 'Question-based - Ask for engagement' },
                    { value: 'none', label: 'Minimal - Let content speak for itself' },
                  ]}
                />

                <Select
                  label={t('brandSetup.hashtagStrategy')}
                  description={t('brandSetup.hashtagStrategyDesc')}
                  value={formData.hashtagStrategy}
                  onChange={(value: string | null) => updateField('hashtagStrategy', value)}
                  data={[
                    { value: 'none', label: 'None - No hashtags' },
                    { value: 'minimal', label: 'Minimal - 1-3 hashtags' },
                    { value: 'moderate', label: 'Moderate - 4-7 hashtags' },
                    { value: 'extensive', label: 'Extensive - 8+ hashtags' },
                  ]}
                />

                <Select
                  label={t('brandSetup.frequency')}
                  description={t('brandSetup.frequencyDesc')}
                  value={formData.postFrequency}
                  onChange={(value: string | null) => updateField('postFrequency', value)}
                  data={[
                    { value: 'daily', label: 'Daily' },
                    { value: 'few-times-week', label: 'Few times per week' },
                    { value: 'weekly', label: 'Weekly' },
                    { value: 'custom', label: 'Custom schedule' },
                  ]}
                />
              </Stack>
            </Stack>
          )}

          {/* Step 5: Review */}
          {active === 4 && (
            <Stack gap="lg">
              <Box ta="center" mb="md">
                <Title order={4} mb={4}>{t('brandSetup.step5Title')}</Title>
                <Text size="sm" c="dimmed">{t('brandSetup.step5Desc')}</Text>
              </Box>

              <Stack gap="md">
                <Card p="md" withBorder>
                  <Stack gap="sm">
                    <Group justify="space-between">
                      <Text fw={500}>Brand Name:</Text>
                      <Text>{formData.brandName}</Text>
                    </Group>
                    <Group justify="space-between">
                      <Text fw={500}>Target Audience:</Text>
                      <Text>{formData.targetAudience}</Text>
                    </Group>
                    <Group justify="space-between">
                      <Text fw={500}>Tone:</Text>
                      <Badge>{formData.tone}</Badge>
                    </Group>
                    <Group justify="space-between">
                      <Text fw={500}>Writing Style:</Text>
                      <Badge>{formData.writingStyle}</Badge>
                    </Group>
                    <Group justify="space-between">
                      <Text fw={500}>Main Content Topics (AI Focus):</Text>
                      <Text>{formData.contentPillars.join(', ') || 'None specified'}</Text>
                    </Group>
                  </Stack>
                </Card>

                <Text size="sm" c="dimmed">
                  {t('brandSetup.reviewDisclaimer')}
                </Text>
              </Stack>
            </Stack>
          )}
        </Box>

        {/* Navigation */}
        <Group justify="space-between" mt="xl">
          <Button
            variant="subtle"
            onClick={prevStep}
            disabled={active === 0}
          >
            {t('brandSetup.back')}
          </Button>

          <Group>
            {active < 4 ? (
              <Button
                onClick={nextStep}
                disabled={!isStepValid(active)}
              >
                {t('brandSetup.next')}
              </Button>
            ) : (
              <Button
                onClick={handleComplete}
                loading={loading}
                leftSection={<IconChecks size={16} />}
              >
                {t('brandSetup.completeBtn')}
              </Button>
            )}
          </Group>
        </Group>
      </Stack>
    </Modal>
  );
};

export default BrandSetupWizard;