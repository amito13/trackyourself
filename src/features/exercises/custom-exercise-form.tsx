import { useState, type ReactNode } from 'react';
import { Alert, Pressable, Text, TextInput, View } from 'react-native';
import { Button, Card, Chip, Icon, Notice } from '@/components/ui';
import { useTheme } from '@/constants/theme';
import type { Exercise, Repositories, TrackingType, WeightType } from '@/db/repositories';
import { CUSTOM_EXERCISE_NAME_MAX } from '@/db/repositories/exercises';
import { errorMessage } from '@/utils/display';

/**
 * Collapsed "Add your own" row that expands into a small form. With one muscle
 * group it is fixed (plan wizard section); with several the user picks one.
 */
export function AddCustomExercise({
  repositories,
  muscleGroups,
  onCreated,
}: {
  repositories: Repositories;
  muscleGroups: string[];
  onCreated: (exercise: Exercise) => void | Promise<void>;
}) {
  const { colors, ui } = useTheme();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [group, setGroup] = useState(muscleGroups[0] ?? '');
  const [tracking, setTracking] = useState<TrackingType>('reps');
  const [weight, setWeight] = useState<WeightType>('weighted');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const muscleGroup = muscleGroups.includes(group) ? group : (muscleGroups[0] ?? '');

  function close() {
    setOpen(false);
    setName('');
    setError(null);
  }
  async function save() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const exercise = await repositories.exercises.createCustom({
        name,
        muscleGroup,
        trackingType: tracking,
        weightType: weight,
      });
      await onCreated(exercise);
      close();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Add your own ${muscleGroups.length === 1 ? muscleGroups[0] + ' ' : ''}exercise`}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [
          ui.row,
          {
            padding: 14,
            borderRadius: 14,
            borderWidth: 1,
            borderStyle: 'dashed',
            borderColor: colors.accentBorder,
            opacity: pressed ? 0.6 : 1,
          },
        ]}
      >
        <Icon name="plus-circle" color={colors.accent} />
        <View style={ui.flex}>
          <Text style={[ui.body, { fontWeight: '600', color: colors.accent }]}>
            Add your own exercise
          </Text>
          <Text style={ui.small}>Can’t find it? Create your version.</Text>
        </View>
      </Pressable>
    );
  }

  return (
    <Card style={{ borderColor: colors.accent, gap: 14 }}>
      <View style={ui.between}>
        <Text style={ui.heading}>
          New {muscleGroups.length === 1 ? muscleGroups[0] : ''} exercise
        </Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Cancel" onPress={close} hitSlop={10}>
          <Icon name="x" color={colors.muted} />
        </Pressable>
      </View>
      <TextInput
        style={ui.input}
        value={name}
        onChangeText={setName}
        placeholder="e.g. Meadows Row"
        placeholderTextColor={colors.muted}
        maxLength={CUSTOM_EXERCISE_NAME_MAX}
        autoFocus
        autoCapitalize="words"
        returnKeyType="done"
        onSubmitEditing={() => void save()}
        accessibilityLabel="Exercise name"
      />
      {muscleGroups.length > 1 && (
        <Choice label="BODY PART">
          {muscleGroups.map((part) => (
            <Chip key={part} label={part} selected={part === muscleGroup} onPress={() => setGroup(part)} />
          ))}
        </Choice>
      )}
      <Choice label="TRACK BY">
        <Chip label="Reps" selected={tracking === 'reps'} onPress={() => setTracking('reps')} />
        <Chip label="Time" selected={tracking === 'duration'} onPress={() => setTracking('duration')} />
      </Choice>
      <Choice label="LOAD">
        <Chip label="Weighted" selected={weight === 'weighted'} onPress={() => setWeight('weighted')} />
        <Chip label="Bodyweight" selected={weight === 'bodyweight'} onPress={() => setWeight('bodyweight')} />
      </Choice>
      {error && <Notice error message={error} />}
      <Button
        title="Save exercise"
        icon="check"
        onPress={() => void save()}
        loading={busy}
        disabled={!name.trim() || !muscleGroup}
      />
    </Card>
  );
}

/** Inline editor for one of the user's own exercises: rename it or delete it. */
export function EditCustomExercise({
  repositories,
  exercise,
  onRenamed,
  onDeleted,
  onClose,
}: {
  repositories: Repositories;
  exercise: Exercise;
  onRenamed: (exercise: Exercise) => void;
  onDeleted: (id: string) => void;
  onClose: () => void;
}) {
  const { colors, ui } = useTheme();
  const [name, setName] = useState(exercise.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }
  function rename() {
    void run(async () => {
      onRenamed(await repositories.exercises.renameCustom(exercise.id, name));
      onClose();
    });
  }
  function confirmDelete() {
    Alert.alert(
      `Delete ${exercise.name}?`,
      'It will be removed from your exercise list and your plan. Workouts you already logged keep it.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () =>
            void run(async () => {
              await repositories.exercises.deleteCustom(exercise.id);
              onDeleted(exercise.id);
            }),
        },
      ],
    );
  }

  return (
    <Card style={{ borderColor: colors.accent, gap: 14 }}>
      <View style={ui.between}>
        <Text style={ui.heading}>Edit exercise</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} hitSlop={10}>
          <Icon name="x" color={colors.muted} />
        </Pressable>
      </View>
      <TextInput
        style={ui.input}
        value={name}
        onChangeText={setName}
        maxLength={CUSTOM_EXERCISE_NAME_MAX}
        autoFocus
        autoCapitalize="words"
        returnKeyType="done"
        onSubmitEditing={rename}
        accessibilityLabel="Exercise name"
      />
      <Text style={ui.small}>{exerciseKindLabel(exercise)} · {exercise.muscle_group}</Text>
      {error && <Notice error message={error} />}
      <Button
        title="Save name"
        icon="check"
        onPress={rename}
        loading={busy}
        disabled={!name.trim() || name.trim() === exercise.name}
      />
      <Button title="Delete exercise" icon="trash-2" destructive onPress={confirmDelete} disabled={busy} />
    </Card>
  );
}

function Choice({ label, children }: { label: string; children: ReactNode }) {
  const { ui } = useTheme();
  return (
    <View style={ui.smallStack}>
      <Text style={ui.label}>{label}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{children}</View>
    </View>
  );
}

export function exerciseKindLabel(exercise: Exercise) {
  return [
    exercise.is_custom ? 'Custom' : null,
    exercise.tracking_type === 'duration' ? 'Time based' : 'Reps',
    exercise.default_weight_type === 'bodyweight' ? 'Bodyweight' : 'Weighted',
  ]
    .filter(Boolean)
    .join(' · ');
}
